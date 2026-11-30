import { Prisma, type PrismaClient } from "@prisma/client";

import { writePlatformAuditEvent } from "@/lib/audit/platform";

import { owedBy } from "../customers/credit";
import { useVoucher } from "../customers/vouchers";
import { millRefusal } from "../errors";
import { nextDailyCode } from "../records/codes";
import { issueFromLot } from "../stock/ledger";
import type { OrderActor } from "./customer-orders";
import { TRIP_ENTITY, tripAudit, tripOrThrow } from "./trips-flow";

/**
 * On the route (Grandmeal spec, Stage 4). The rep's terminal shows only that
 * rep's trip: the route, customers in stop order, bags per delivery and the
 * spare bags left. The rep delivers (full or fewer bags, the payment and its
 * method), sells spare bags to any customer, adds a new customer who can be
 * sold to at once, and applies a customer's voucher to a line. A customer who
 * owes on an earlier sale gets no new sale until it is paid. Everything comes
 * off the truck's own location, oldest batch first. A request queued offline
 * carries an id, so it is made once when signal returns.
 */

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
const ZERO = D(0);
export const ROUTE_PAYMENTS = ["CASH", "ECOCASH", "BANK", "ON_ACCOUNT"] as const;
export type RoutePayment = (typeof ROUTE_PAYMENTS)[number];
/**
 * When a buyer takes fewer bags than ordered, the rep says what happens to the
 * rest: sell them to another customer on this trip, send them back to the
 * store (counted back in at the end of the trip), or deliver them to this
 * buyer later. The first two close the order at what was taken.
 */
export const SHORT_ACTIONS = ["SELL_ELSEWHERE", "CLOSE_SHORT", "DELIVER_LATER"] as const;
export type ShortAction = (typeof SHORT_ACTIONS)[number];

/** Who works the route: the trip's rep, or its driver when it goes out with no rep. */
const workerOf = (trip: { driverId: string | null; salesRepId: string | null }) => trip.salesRepId ?? trip.driverId;

function repOf(trip: { code: string; driverId: string | null; salesRepId: string | null; status: string }, actor: OrderActor) {
  if (workerOf(trip) !== actor.userId) throw millRefusal(`${trip.code} is another rep's trip.`);
  if (trip.status !== "OUT") throw millRefusal(trip.status === "RETURNED" || trip.status === "BALANCED" || trip.status === "CLOSED" ? `${trip.code} is back.` : `${trip.code} has not left yet.`);
}

/** Take bags of a product off the truck, oldest batch first. */
async function offTruck(tx: Tx, args: { companyId: string; userId: string; truckId: string; productId: string; bags: number; sourceType: string; sourceId: string; reference: string }) {
  const balances = await tx.millingLotBalance.findMany({
    where: { companyId: args.companyId, stockLocationId: args.truckId, lot: { productId: args.productId } },
    include: { lot: { select: { producedAt: true } } },
  });
  balances.sort((a, b) => a.lot.producedAt.getTime() - b.lot.producedAt.getTime());
  const free = balances.reduce((sum, row) => sum.plus(row.quantity).minus(row.reserved), ZERO);
  if (free.lt(args.bags)) {
    const product = await tx.product.findUnique({ where: { id: args.productId }, select: { name: true } });
    throw millRefusal(`Only ${free.toString()} bags of ${product?.name ?? "that product"} are on the truck.`);
  }
  let left = D(args.bags);
  for (const balance of balances) {
    if (left.lte(0)) break;
    const take = Prisma.Decimal.min(balance.quantity.minus(balance.reserved), left);
    if (take.lte(0)) continue;
    await issueFromLot(tx, { companyId: args.companyId, userId: args.userId, lotId: balance.lotId, stockLocationId: args.truckId, quantity: take, reason: "DESPATCH", sourceType: args.sourceType, sourceId: args.sourceId, reference: args.reference });
    left = left.minus(take);
  }
}

/** A line's share of its voucher, for the bags handed over. */
const shareOf = (discount: Prisma.Decimal, delivered: number, bags: number) => (bags ? discount.times(delivered).dividedBy(bags).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) : ZERO);

/**
 * Deliver: the bags handed over (full or fewer), the payment and its method.
 * The delivery is Complete and the sale is for the bags delivered. Fewer bags
 * need the rep's choice: close the order short, or deliver the balance later.
 */
export async function deliverOnTrip(
  db: Db,
  args: {
    actor: OrderActor;
    tripId: string;
    deliveryId: string;
    lines: Array<{ lineId: string; deliveredBags: number }>;
    payment: RoutePayment;
    paidAmount?: number | null;
    shortAction?: ShortAction | null;
    receivedBy?: string | null;
    photoUrl?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    clientRequestId?: string | null;
  },
) {
  const { actor } = args;
  if (!ROUTE_PAYMENTS.includes(args.payment)) throw millRefusal("Say how they paid.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    const delivery = trip.deliveries.find((entry) => entry.id === args.deliveryId);
    if (!delivery) throw millRefusal("That delivery is not on this trip.");
    if (delivery.status !== "ASSIGNED") {
      if (args.clientRequestId && delivery.clientRequestId === args.clientRequestId) return delivery;
      throw millRefusal("That delivery is already recorded.");
    }
    repOf(trip, actor);
    for (const line of delivery.lines) {
      const entry = args.lines.find((row) => row.lineId === line.id);
      if (!entry) throw millRefusal("Record the bags handed over for every line.");
      if (!Number.isInteger(entry.deliveredBags) || entry.deliveredBags < 0 || entry.deliveredBags > line.bags) throw millRefusal(`Between 0 and ${line.bags} bags were handed over.`);
    }
    const short = delivery.lines.some((line) => args.lines.find((row) => row.lineId === line.id)!.deliveredBags < line.bags);
    if (short && (!args.shortAction || !SHORT_ACTIONS.includes(args.shortAction))) throw millRefusal("Fewer bags were taken: sell the rest to another customer, send them back to the store, or deliver them later.");

    let gross = ZERO;
    let discount = ZERO;
    for (const line of delivery.lines) {
      const delivered = args.lines.find((row) => row.lineId === line.id)!.deliveredBags;
      gross = gross.plus(line.unitPrice.times(delivered));
      discount = discount.plus(shareOf(line.discount, delivered, line.bags));
      await tx.millingTripDeliveryLine.update({ where: { id: line.id }, data: { deliveredBags: delivered } });
      if (delivered > 0) {
        await offTruck(tx, { companyId: actor.companyId, userId: actor.userId, truckId: trip.truckLocationId!, productId: line.productId, bags: delivered, sourceType: "MillingTripDelivery", sourceId: delivery.id, reference: trip.code });
      }
    }
    const due = gross.minus(discount);
    const paid = args.payment === "ON_ACCOUNT" ? ZERO : D(args.paidAmount ?? due);
    if (paid.lt(0)) throw millRefusal("What they paid is nothing or more.");
    const updated = await tx.millingTripDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "COMPLETE",
        shortAction: short ? args.shortAction! : null,
        payment: args.payment,
        paidAmount: paid,
        grossAmount: gross,
        discount,
        amountDue: due,
        receivedBy: args.receivedBy?.trim() || null,
        photoUrl: args.photoUrl ?? null,
        latitude: args.latitude ?? null,
        longitude: args.longitude ?? null,
        completedById: actor.userId,
        completedAt: new Date(),
        clientRequestId: args.clientRequestId ?? null,
      },
    });
    await settleOrder(tx, { companyId: actor.companyId, userId: actor.userId, orderId: delivery.orderId });
    await writePlatformAuditEvent(
      {
        companyId: actor.companyId,
        actorId: actor.userId,
        eventType: "milling.trip-delivery.complete",
        entityType: "MillingTripDelivery",
        entityId: delivery.id,
        payload: { trip: trip.code, from: "ASSIGNED", to: "COMPLETE", gross: gross.toString(), discount: discount.toString(), paid: paid.toString(), payment: args.payment, shortAction: short ? args.shortAction : null, lines: args.lines },
      },
      tx,
    );
    return updated;
  });
}

/**
 * An order is Complete when nothing is left to hand over: every bag delivered
 * or closed short, with no delivery still waiting. One the rep will finish
 * later stays Ongoing.
 */
async function settleOrder(tx: Tx, args: { companyId: string; userId: string; orderId: string }) {
  const order = await tx.millingCustomerOrder.findUniqueOrThrow({ where: { id: args.orderId }, include: { lines: true } });
  if (order.status !== "ONGOING") return;
  const deliveries = await tx.millingTripDelivery.findMany({ where: { orderId: order.id, status: { not: "CANCELLED" } }, include: { lines: true } });
  if (deliveries.some((delivery) => delivery.status === "ASSIGNED")) return;
  const closedShort = deliveries.some((delivery) => delivery.shortAction === "CLOSE_SHORT" || delivery.shortAction === "SELL_ELSEWHERE");
  const handed = (lineId: string) => deliveries.flatMap((delivery) => delivery.lines).filter((line) => line.orderLineId === lineId).reduce((sum, line) => sum + (line.deliveredBags ?? 0), 0);
  const done = closedShort || order.lines.every((line) => handed(line.id) >= line.bags);
  if (!done) return;
  await tx.millingCustomerOrder.update({ where: { id: order.id }, data: { status: "COMPLETE", completedAt: new Date() } });
  await writePlatformAuditEvent({ companyId: args.companyId, actorId: args.userId, eventType: "milling.customer-order.complete", entityType: "MillingCustomerOrder", entityId: order.id, payload: { from: "ONGOING", to: "COMPLETE", closedShort } }, tx);
}

/**
 * Bags free to sell on the truck, by product: the spare bags, and what buyers
 * did not take where the rep chose to sell the rest elsewhere, less what route
 * sales took. Bags sent back to the store are not here; they come back with
 * the truck.
 */
export async function sparesLeft(db: Db | Tx, tripId: string) {
  const [spares, freed, sold] = await Promise.all([
    db.millingTripSpare.findMany({ where: { tripId } }),
    db.millingTripDeliveryLine.findMany({ where: { delivery: { tripId, status: { not: "CANCELLED" }, shortAction: "SELL_ELSEWHERE" } }, select: { productId: true, bags: true, deliveredBags: true } }),
    db.millingSaleLine.findMany({ where: { sale: { routeTripId: tripId, status: "SOLD" } }, select: { productId: true, bags: true } }),
  ]);
  const free = new Map<string, number>();
  for (const spare of spares) free.set(spare.productId, (free.get(spare.productId) ?? 0) + spare.bags);
  for (const line of freed) free.set(line.productId, (free.get(line.productId) ?? 0) + line.bags - (line.deliveredBags ?? 0));
  for (const line of sold) free.set(line.productId, (free.get(line.productId) ?? 0) - line.bags);
  // A planned spare stays listed at nothing left; freed bags only while some are.
  return new Map([...free].filter(([productId, bags]) => bags > 0 || spares.some((spare) => spare.productId === productId)));
}

/** A new customer the rep meets on the route: saved as added by that rep on that trip, and sold to at once. */
export async function addRouteCustomer(db: Db | Tx, args: { actor: OrderActor; tripId: string; name: string; phone?: string | null; latitude?: number | null; longitude?: number | null }) {
  const run = async (tx: Tx) => {
    const trip = await tripOrThrow(tx, args.actor.companyId, args.tripId);
    repOf(trip, args.actor);
    const name = args.name.trim();
    if (name.length < 2) throw millRefusal("Name the new customer.");
    const customer = await tx.customer.create({ data: { companyId: args.actor.companyId, name, phone: args.phone?.trim() || null }, select: { id: true, name: true } });
    await tx.millingCustomerOrigin.create({ data: { companyId: args.actor.companyId, customerId: customer.id, addedById: args.actor.userId, tripId: trip.id, latitude: args.latitude ?? null, longitude: args.longitude ?? null } });
    await tripAudit(tx, args.actor.companyId, args.actor.userId, trip.id, "customer-added", { customerId: customer.id, name: customer.name });
    return customer;
  };
  return "$transaction" in db ? (db as Db).$transaction(run) : run(db as Tx);
}

/**
 * A route sale: spare bags to any customer, existing or new, for any payment
 * method. The voucher, if any, comes off the first line. A customer who owes
 * on an earlier sale is refused until it is paid.
 */
export async function routeSale(
  db: Db,
  args: {
    actor: OrderActor;
    tripId: string;
    customerId?: string | null;
    newCustomer?: { name: string; phone?: string | null; latitude?: number | null; longitude?: number | null } | null;
    lines: Array<{ productId: string; bags: number }>;
    payment: RoutePayment;
    voucherId?: string | null;
    clientRequestId?: string | null;
  },
) {
  const { actor } = args;
  if (!ROUTE_PAYMENTS.includes(args.payment)) throw millRefusal("Say how they paid.");
  const lines = args.lines.filter((line) => line.bags > 0);
  if (!lines.length) throw millRefusal("Enter the bags sold.");
  for (const line of lines) if (!Number.isInteger(line.bags)) throw millRefusal("Bags are whole numbers.");
  if (args.clientRequestId) {
    const made = await db.millingSale.findUnique({ where: { companyId_clientRequestId: { companyId: actor.companyId, clientRequestId: args.clientRequestId } }, include: { lines: true } });
    if (made) return made;
  }
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    repOf(trip, actor);
    let customer: { id: string; name: string } | null = null;
    if (args.customerId) {
      customer = await tx.customer.findFirst({ where: { id: args.customerId, companyId: actor.companyId }, select: { id: true, name: true } });
      if (!customer) throw millRefusal("That customer is not in this workspace.");
      const owes = await owedBy(tx, actor.companyId, customer.id);
      if (owes > 0) throw millRefusal(`${customer.name} still owes $${owes.toFixed(2)} on an earlier sale. No new sale until it is paid.`);
    } else if (args.newCustomer) {
      customer = await addRouteCustomer(tx, { actor, tripId: trip.id, ...args.newCustomer });
    }
    if (args.payment === "ON_ACCOUNT" && !customer) throw millRefusal("Choose the customer the bags go on account to.");
    if (args.voucherId && !customer) throw millRefusal("A voucher is a customer's: choose the customer.");

    const left = await sparesLeft(tx, trip.id);
    const products = await tx.product.findMany({ where: { companyId: actor.companyId, id: { in: lines.map((line) => line.productId) } }, select: { id: true, name: true, standardPrice: true } });
    for (const line of lines) {
      const product = products.find((entry) => entry.id === line.productId);
      if (!product) throw millRefusal("A line names a product that is not in this workspace.");
      const spare = left.get(product.id) ?? 0;
      if (line.bags > spare) throw millRefusal(`Only ${spare} bags of ${product.name} are free to sell on the truck.`);
      if (product.standardPrice.lte(0)) throw millRefusal(`${product.name} has no price.`);
    }
    const code = await nextDailyCode(tx, "millingSale", actor.companyId, "SL");
    const truck = await tx.stockLocation.findUniqueOrThrow({ where: { id: trip.truckLocationId! }, select: { siteId: true } });
    const gross = lines.reduce((sum, line) => sum.plus(products.find((product) => product.id === line.productId)!.standardPrice.times(line.bags)), ZERO);
    const sale = await tx.millingSale.create({
      data: {
        companyId: actor.companyId,
        code,
        source: "ROUTE",
        siteId: truck.siteId,
        stockLocationId: trip.truckLocationId,
        routeTripId: trip.id,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? null,
        payment: args.payment,
        grossAmount: gross,
        discountAmount: ZERO,
        totalAmount: gross,
        soldById: actor.userId,
        clientRequestId: args.clientRequestId ?? null,
        lines: {
          create: lines.map((line) => {
            const price = products.find((product) => product.id === line.productId)!.standardPrice;
            return { productId: line.productId, bags: line.bags, unitPrice: price, discountPerBag: ZERO, amount: price.times(line.bags) };
          }),
        },
      },
      include: { lines: true },
    });
    let discount = ZERO;
    if (args.voucherId && customer) {
      const first = sale.lines[0]!;
      discount = await useVoucher(tx, { companyId: actor.companyId, userId: actor.userId, voucherId: args.voucherId, customerId: customer.id, bags: first.bags, unitPrice: first.unitPrice, saleLineId: first.id });
      const perBag = discount.dividedBy(first.bags).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      await tx.millingSaleLine.update({ where: { id: first.id }, data: { discountPerBag: perBag, amount: first.amount.minus(discount) } });
      await tx.millingSale.update({ where: { id: sale.id }, data: { discountAmount: discount, totalAmount: gross.minus(discount) } });
    }
    for (const line of lines) {
      await offTruck(tx, { companyId: actor.companyId, userId: actor.userId, truckId: trip.truckLocationId!, productId: line.productId, bags: line.bags, sourceType: "MillingSale", sourceId: sale.id, reference: code });
    }
    await writePlatformAuditEvent(
      { companyId: actor.companyId, actorId: actor.userId, eventType: "milling.sale.route", entityType: TRIP_ENTITY, entityId: trip.id, payload: { code, customerId: customer?.id ?? null, payment: args.payment, gross: gross.toString(), discount: discount.toString(), lines } },
      tx,
    );
    return tx.millingSale.findUniqueOrThrow({ where: { id: sale.id }, include: { lines: true } });
  });
}

/**
 * The rep's terminal: their trip out today (or the one loaded and waiting),
 * its route, customers in stop order with the bags of each delivery, the spare
 * bags left and who is blocked for owing. No cost, margin or account figures.
 */
export async function repBoard(db: Db, actor: OrderActor) {
  const trip = await db.millingDelivery.findFirst({
    where: { companyId: actor.companyId, status: { in: ["OUT", "LOADED"] }, OR: [{ salesRepId: actor.userId }, { salesRepId: null, driverId: actor.userId }] },
    orderBy: [{ status: "desc" }, { dispatchDate: "desc" }],
    include: { deliveries: { include: { lines: true }, orderBy: { stop: "asc" } }, spares: true },
  });
  if (!trip) return { trip: null };
  const [route, vehicle, customers, products, left, routeCustomers] = await Promise.all([
    trip.routeId ? db.customerRoute.findUnique({ where: { id: trip.routeId }, select: { code: true, name: true } }) : null,
    db.equipment.findUnique({ where: { id: trip.vehicleId }, select: { equipmentCode: true, name: true, registrationNumber: true } }),
    db.customer.findMany({ where: { id: { in: trip.deliveries.map((delivery) => delivery.customerId) } }, select: { id: true, name: true, phone: true } }),
    db.product.findMany({ where: { companyId: actor.companyId, unit: "BAG", archivedAt: null }, select: { id: true, name: true, standardPrice: true } }),
    sparesLeft(db, trip.id),
    trip.routeId ? db.customer.findMany({ where: { companyId: actor.companyId, routeId: trip.routeId }, orderBy: { routeStop: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  const owing = new Map<string, number>();
  for (const customer of [...customers, ...routeCustomers]) if (!owing.has(customer.id)) owing.set(customer.id, await owedBy(db, actor.companyId, customer.id));
  const name = (id: string) => products.find((product) => product.id === id)?.name ?? "";
  return {
    trip: { id: trip.id, code: trip.code, status: trip.status, dispatchDate: trip.dispatchDate, route: route ? `${route.code} · ${route.name}` : null, truck: vehicle ? `${vehicle.equipmentCode} · ${vehicle.registrationNumber ?? vehicle.name}` : null },
    stops: trip.deliveries
      .filter((delivery) => delivery.status !== "CANCELLED")
      .map((delivery) => ({
        id: delivery.id,
        stop: delivery.stop,
        status: delivery.status,
        customerId: delivery.customerId,
        customer: customers.find((customer) => customer.id === delivery.customerId)?.name ?? "",
        phone: customers.find((customer) => customer.id === delivery.customerId)?.phone ?? null,
        lines: delivery.lines.map((line) => ({ id: line.id, productId: line.productId, product: name(line.productId), bags: line.bags, deliveredBags: line.deliveredBags, price: Number(line.unitPrice), discount: Number(line.discount) })),
      })),
    spares: [...left.entries()].map(([productId, bags]) => ({ productId, product: name(productId), bags, price: Number(products.find((product) => product.id === productId)?.standardPrice ?? 0) })),
    customers: routeCustomers.map((customer) => ({ ...customer, blocked: (owing.get(customer.id) ?? 0) > 0 })),
  };
}
