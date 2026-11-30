import { Prisma, type PrismaClient } from "@prisma/client";

import { writePlatformAuditEvent } from "@/lib/audit/platform";

import { can, millAccessFor, type MillCapability } from "../access/groups";
import { millRefusal } from "../errors";
import { assertNotBlocked, raiseException } from "../exceptions/exceptions";
import { availabilityByCode } from "../maintenance/equipment";
import { nextDailyCode } from "../records/codes";
import { moveLot, releaseReservation, reserve } from "../stock/ledger";
import type { OrderActor } from "./customer-orders";

/**
 * Trips (Grandmeal spec, Stage 3): a trip is one truck leaving the factory.
 *
 *   PLANNED   the manager names the truck, driver, sales rep, route and date; the
 *             accountant assigns Ongoing orders on the route as deliveries; the
 *             manager adds spare bags for route sales. Their bags are kept, oldest
 *             batch first, in the store.
 *   LOADED    stores loads the truck by batch, the oldest proposed first. The load
 *             equals the deliveries plus the spares, and fits the truck.
 *   OUT       the driver has recorded fuel, odometer and time out, and security has
 *             approved the truck at the gate: only then do the bags move from the
 *             store to the truck's own location. They are still the mill's.
 *   RETURNED  back at the factory the driver records fuel, odometer and time in and
 *             security approves the return. Distance and fuel used follow.
 *
 * Delivering, route sales, the count back and closing are Stages 4 to 6.
 * Each step checks who may take it, in the service, not only on the route.
 */

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
export const TRIP_ENTITY = "MillingDelivery";
export const TRIP_DELIVERY_ENTITY = "MillingTripDelivery";
const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
const ZERO = D(0);

export const TRIP_STATES = ["PLANNED", "LOADED", "OUT", "RETURNED", "BALANCED", "CLOSED", "CANCELLED"] as const;
export type TripState = (typeof TRIP_STATES)[number];
export const TRIP_STATE_WORDS: Record<TripState, string> = {
  PLANNED: "Planned",
  LOADED: "Loaded",
  OUT: "Out",
  RETURNED: "Returned",
  BALANCED: "Balanced",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

function rights(actor: OrderActor) {
  const access = millAccessFor(actor.role, actor.groups);
  return (capability: MillCapability) => can(access, capability);
}
function need(actor: OrderActor, capability: MillCapability, words: string) {
  if (!rights(actor)(capability)) throw millRefusal(words);
}

export async function tripOrThrow(tx: Tx, companyId: string, tripId: string) {
  await tx.$queryRaw`SELECT "id" FROM "MillingDelivery" WHERE "id" = ${tripId} FOR UPDATE`;
  const trip = await tx.millingDelivery.findFirst({ where: { id: tripId, companyId }, include: { lines: true, spares: true, deliveries: { include: { lines: true } } } });
  if (!trip) throw millRefusal("That trip is not in this workspace.");
  return trip;
}

export async function tripAudit(tx: Tx, companyId: string, actorId: string, id: string, action: string, payload?: Record<string, unknown>, reason?: string) {
  await writePlatformAuditEvent({ companyId, actorId, eventType: `milling.trip.${action}`, entityType: TRIP_ENTITY, entityId: id, payload, reason }, tx);
}

async function inGroup(tx: Tx, companyId: string, userId: string, groupCode: string) {
  return Boolean(await tx.millingGroupMember.findFirst({ where: { companyId, userId, groupCode }, select: { id: true } }));
}

/** The truck's own stock location at its site, made the first time it carries bags. */
async function truckLocation(tx: Tx, args: { companyId: string; siteId: string; vehicle: { id: string; equipmentCode: string; name: string } }) {
  const code = `TRK-${args.vehicle.equipmentCode}`.toUpperCase();
  const existing = await tx.stockLocation.findFirst({ where: { siteId: args.siteId, code }, select: { id: true } });
  const location = existing ?? (await tx.stockLocation.create({ data: { siteId: args.siteId, code, name: `Truck ${args.vehicle.name}` }, select: { id: true } }));
  await tx.millingLocationProfile.upsert({
    where: { stockLocationId: location.id },
    create: { companyId: args.companyId, stockLocationId: location.id, kind: "VEHICLE" },
    update: { kind: "VEHICLE" },
  });
  return location.id;
}

/** Free bags of a product at one store, released lots, oldest batch first by date produced. */
export async function freeLots(tx: Tx, companyId: string, productId: string, storeId: string) {
  const balances = await tx.millingLotBalance.findMany({
    where: { companyId, stockLocationId: storeId, lot: { productId, status: "AVAILABLE" } },
    include: { lot: { select: { code: true, producedAt: true } } },
  });
  return balances
    .map((row) => ({ lotId: row.lotId, code: row.lot.code, producedAt: row.lot.producedAt, free: row.quantity.minus(row.reserved) }))
    .filter((row) => row.free.gt(0))
    .sort((a, b) => a.producedAt.getTime() - b.producedAt.getTime());
}

async function productName(tx: Tx, productId: string) {
  return (await tx.product.findUnique({ where: { id: productId }, select: { name: true } }))?.name ?? "that product";
}

/** Keep `bags` for a source at the store, oldest batch first; refuses, naming the product, when they are not there. */
async function keepBags(tx: Tx, args: { companyId: string; userId: string; storeId: string; productId: string; bags: number; sourceType: string; sourceId: string }) {
  const lots = await freeLots(tx, args.companyId, args.productId, args.storeId);
  const free = lots.reduce((sum, row) => sum.plus(row.free), ZERO);
  if (free.lt(args.bags)) throw millRefusal(`Only ${free.toString()} bags of ${await productName(tx, args.productId)} are free in the store; the trip needs ${args.bags}.`);
  let left = D(args.bags);
  for (const lot of lots) {
    if (left.lte(0)) break;
    const take = Prisma.Decimal.min(lot.free, left);
    await reserve(tx, { companyId: args.companyId, userId: args.userId, lotId: lot.lotId, stockLocationId: args.storeId, quantity: take, sourceType: args.sourceType, sourceId: args.sourceId });
    left = left.minus(take);
  }
}

async function releaseFor(tx: Tx, companyId: string, sourceType: string, sourceIds: string[]) {
  if (!sourceIds.length) return;
  const open = await tx.millingReservation.findMany({ where: { companyId, sourceType, sourceId: { in: sourceIds }, status: "ACTIVE" } });
  for (const reservation of open) await releaseReservation(tx, { companyId, reservationId: reservation.id });
}

/** What the trip must carry, by product: its deliveries plus its spares. */
export function requiredBags(trip: { deliveries: Array<{ status: string; lines: Array<{ productId: string; bags: number }> }>; spares: Array<{ productId: string; bags: number }> }) {
  const need = new Map<string, number>();
  for (const delivery of trip.deliveries) {
    if (delivery.status === "CANCELLED") continue;
    for (const line of delivery.lines) need.set(line.productId, (need.get(line.productId) ?? 0) + line.bags);
  }
  for (const spare of trip.spares) need.set(spare.productId, (need.get(spare.productId) ?? 0) + spare.bags);
  return need;
}

/** The manager plans a trip: the truck, its driver, the sales rep, the route and the dispatch date. */
export async function planTrip(
  db: Db,
  args: { actor: OrderActor; vehicleId: string; driverId?: string | null; salesRepId?: string | null; routeId?: string | null; dispatchDate: string; storeLocationId?: string | null; notes?: string | null },
) {
  const { actor } = args;
  need(actor, "delivery.manage", "Only the manager plans trips.");
  const dispatchDate = new Date(`${args.dispatchDate}T00:00:00Z`);
  if (Number.isNaN(dispatchDate.getTime())) throw millRefusal("Choose the dispatch date.");
  return db.$transaction(async (tx) => {
    const vehicle = await tx.equipment.findFirst({ where: { id: args.vehicleId, site: { companyId: actor.companyId }, category: "VEHICLE", isActive: true }, select: { id: true, equipmentCode: true, name: true, siteId: true } });
    if (!vehicle) throw millRefusal("That is not one of the mill's trucks.");
    // The driver and the rep are independent, and either may go alone: a rep who drives, or a driver delivering with no rep.
    if (!args.driverId && !args.salesRepId) throw millRefusal("Name the driver, the sales rep, or both.");
    if (args.driverId && !(await inGroup(tx, actor.companyId, args.driverId, "DRIVER"))) throw millRefusal("Choose someone in the Driver group.");
    if (args.salesRepId && !(await inGroup(tx, actor.companyId, args.salesRepId, "SALES_REP"))) throw millRefusal("Choose someone in the Sales rep group.");
    if (args.routeId && !(await tx.customerRoute.findFirst({ where: { id: args.routeId, companyId: actor.companyId }, select: { id: true } }))) throw millRefusal("That route is not in this workspace.");
    const store = args.storeLocationId
      ? await tx.stockLocation.findFirst({ where: { id: args.storeLocationId, siteId: vehicle.siteId, isActive: true }, select: { id: true } })
      : ((await tx.stockLocation.findFirst({ where: { siteId: vehicle.siteId, code: "FG", isActive: true }, select: { id: true } })) ??
        (await tx.stockLocation.findFirst({ where: { siteId: vehicle.siteId, isActive: true, name: { contains: "store", mode: "insensitive" } }, select: { id: true } })));
    if (!store) throw millRefusal("Choose the store the truck loads from.");
    const truckLocationId = await truckLocation(tx, { companyId: actor.companyId, siteId: vehicle.siteId, vehicle });
    const code = await nextDailyCode(tx, "millingDelivery", actor.companyId, "DN");
    const trip = await tx.millingDelivery.create({
      data: {
        companyId: actor.companyId,
        code,
        vehicleId: vehicle.id,
        driverId: args.driverId ?? null,
        salesRepId: args.salesRepId ?? null,
        routeId: args.routeId ?? null,
        dispatchDate,
        storeLocationId: store.id,
        truckLocationId,
        notes: args.notes ?? null,
        createdById: actor.userId,
      },
    });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "planned", { code, vehicle: vehicle.equipmentCode, driverId: args.driverId ?? null, salesRepId: args.salesRepId ?? null, routeId: args.routeId ?? null, dispatchDate: args.dispatchDate });
    return trip;
  });
}

/** Bags of each order line not yet on a delivery that is still going ahead. */
async function linesLeft(tx: Tx, order: { id: string; lines: Array<{ id: string; productId: string; bags: number; unitPrice: Prisma.Decimal | null; discount: Prisma.Decimal }> }) {
  const taken = await tx.millingTripDeliveryLine.findMany({
    where: { orderLineId: { in: order.lines.map((line) => line.id) }, delivery: { status: { not: "CANCELLED" } } },
    select: { orderLineId: true, bags: true, deliveredBags: true, delivery: { select: { status: true, shortAction: true } } },
  });
  return order.lines.map((line) => {
    const used = taken
      .filter((row) => row.orderLineId === line.id)
      // A delivery completed short with the balance to come later only used what was handed over.
      .reduce((sum, row) => sum + (row.delivery.status !== "ASSIGNED" && row.delivery.shortAction === "DELIVER_LATER" ? (row.deliveredBags ?? 0) : row.bags), 0);
    return { ...line, left: line.bags - used };
  });
}

/**
 * The accountant or a manager puts an Ongoing order on a planned trip: one
 * delivery with all the order's bags left. A trip with no driver or no rep yet
 * takes the order's.
 */
export async function assignOrderToTrip(db: Db, args: { actor: OrderActor; tripId: string; orderId: string }) {
  const { actor } = args;
  need(actor, "order.assign", "Only the accountant or a manager assigns orders to trips.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "PLANNED") throw millRefusal(`${trip.code} is ${trip.status.toLowerCase()}; orders go on before it is loaded.`);
    await tx.$queryRaw`SELECT "id" FROM "MillingCustomerOrder" WHERE "id" = ${args.orderId} FOR UPDATE`;
    const order = await tx.millingCustomerOrder.findFirst({ where: { id: args.orderId, companyId: actor.companyId }, include: { lines: true } });
    if (!order) throw millRefusal("That order is not in this workspace.");
    if (order.status !== "ONGOING") throw millRefusal(`${order.code} is ${order.status.toLowerCase()}; only an Ongoing order goes on a trip.`);
    const customer = await tx.customer.findUniqueOrThrow({ where: { id: order.customerId }, select: { name: true, routeId: true, routeStop: true } });
    if (trip.routeId && customer.routeId !== trip.routeId) throw millRefusal(`${customer.name} is not on this trip's route.`);
    if (trip.deliveries.some((delivery) => delivery.orderId === order.id && delivery.status !== "CANCELLED")) throw millRefusal(`${order.code} is already on ${trip.code}.`);
    const left = (await linesLeft(tx, order)).filter((line) => line.left > 0);
    if (!left.length) throw millRefusal(`Every bag of ${order.code} is already on a trip.`);
    const prices = await tx.product.findMany({ where: { id: { in: left.map((line) => line.productId) } }, select: { id: true, standardPrice: true } });
    const delivery = await tx.millingTripDelivery.create({
      data: {
        companyId: actor.companyId,
        tripId: trip.id,
        orderId: order.id,
        customerId: order.customerId,
        stop: customer.routeStop ?? trip.deliveries.length + 1,
        assignedById: actor.userId,
        lines: {
          create: left.map((line) => ({
            orderLineId: line.id,
            productId: line.productId,
            bags: line.left,
            unitPrice: line.unitPrice ?? prices.find((price) => price.id === line.productId)?.standardPrice ?? ZERO,
            // The order line's voucher comes off its first delivery.
            discount: line.left === line.bags ? line.discount : ZERO,
          })),
        },
      },
      include: { lines: true },
    });
    const people = { ...(!trip.driverId && order.driverId ? { driverId: order.driverId } : {}), ...(!trip.salesRepId && order.salesRepId ? { salesRepId: order.salesRepId } : {}) };
    if (Object.keys(people).length) await tx.millingDelivery.update({ where: { id: trip.id }, data: people });
    for (const line of delivery.lines) {
      await keepBags(tx, { companyId: actor.companyId, userId: actor.userId, storeId: trip.storeLocationId!, productId: line.productId, bags: line.bags, sourceType: "MillingTripDeliveryLine", sourceId: line.id });
    }
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "delivery-assigned", { order: order.code, customer: customer.name, lines: delivery.lines.map((line) => ({ productId: line.productId, bags: line.bags })) });
    return delivery;
  });
}

/** Take a delivery off a trip that is not loaded yet: its bags go back to the store. */
export async function removeTripDelivery(db: Db, args: { actor: OrderActor; tripId: string; deliveryId: string }) {
  const { actor } = args;
  need(actor, "order.assign", "Only the accountant or a manager takes orders off trips.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "PLANNED") throw millRefusal(`${trip.code} is ${trip.status.toLowerCase()}; reopen the load first.`);
    const delivery = trip.deliveries.find((entry) => entry.id === args.deliveryId);
    if (!delivery) throw millRefusal("That delivery is not on this trip.");
    await releaseFor(tx, actor.companyId, "MillingTripDeliveryLine", delivery.lines.map((line) => line.id));
    await tx.millingTripDelivery.delete({ where: { id: delivery.id } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "delivery-removed", { orderId: delivery.orderId });
    return tx.millingDelivery.findUniqueOrThrow({ where: { id: trip.id } });
  });
}

/** The manager sets the spare bags, per product, for the rep to sell along the way. They are kept in the store. */
export async function setTripSpares(db: Db, args: { actor: OrderActor; tripId: string; spares: Array<{ productId: string; bags: number }> }) {
  const { actor } = args;
  need(actor, "delivery.manage", "Only the manager adds spare bags.");
  for (const spare of args.spares) if (!Number.isInteger(spare.bags) || spare.bags < 0) throw millRefusal("Spare bags are whole numbers.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "PLANNED") throw millRefusal(`${trip.code} is ${trip.status.toLowerCase()}; reopen the load first.`);
    await releaseFor(tx, actor.companyId, "MillingTripSpare", trip.spares.map((spare) => spare.id));
    await tx.millingTripSpare.deleteMany({ where: { tripId: trip.id } });
    for (const spare of args.spares.filter((entry) => entry.bags > 0)) {
      const product = await tx.product.findFirst({ where: { id: spare.productId, companyId: actor.companyId, unit: "BAG" }, select: { id: true } });
      if (!product) throw millRefusal("Spares are bags of a finished product.");
      const row = await tx.millingTripSpare.create({ data: { tripId: trip.id, productId: product.id, bags: spare.bags } });
      await keepBags(tx, { companyId: actor.companyId, userId: actor.userId, storeId: trip.storeLocationId!, productId: product.id, bags: spare.bags, sourceType: "MillingTripSpare", sourceId: row.id });
    }
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "spares-set", { spares: args.spares });
    return tx.millingTripSpare.findMany({ where: { tripId: trip.id } });
  });
}

/** What stores should load, product by product: the bags needed and the batches proposed, oldest first. */
export async function loadProposal(db: Db | Tx, companyId: string, tripId: string) {
  const trip = await db.millingDelivery.findFirst({ where: { id: tripId, companyId }, include: { spares: true, deliveries: { include: { lines: true } } } });
  if (!trip) throw millRefusal("That trip is not in this workspace.");
  const sources = [
    ...trip.deliveries.filter((delivery) => delivery.status !== "CANCELLED").flatMap((delivery) => delivery.lines.map((line) => ({ type: "MillingTripDeliveryLine", id: line.id }))),
    ...trip.spares.map((spare) => ({ type: "MillingTripSpare", id: spare.id })),
  ];
  const kept = await db.millingReservation.findMany({ where: { companyId, status: "ACTIVE", OR: sources.map((source) => ({ sourceType: source.type, sourceId: source.id })) } });
  const lots = await db.millingLot.findMany({ where: { id: { in: kept.map((row) => row.lotId) } }, select: { id: true, code: true, productId: true, producedAt: true } });
  const need = requiredBags(trip);
  return [...need.entries()].map(([productId, bags]) => {
    const byLot = new Map<string, number>();
    for (const row of kept) {
      const lot = lots.find((entry) => entry.id === row.lotId);
      if (lot?.productId === productId) byLot.set(lot.id, (byLot.get(lot.id) ?? 0) + row.quantity.toNumber());
    }
    return {
      productId,
      bags,
      batches: [...byLot.entries()]
        .map(([lotId, quantity]) => ({ lotId, code: lots.find((lot) => lot.id === lotId)!.code, producedAt: lots.find((lot) => lot.id === lotId)!.producedAt, bags: quantity }))
        .sort((a, b) => a.producedAt.getTime() - b.producedAt.getTime()),
    };
  });
}

/** The load's weight against the truck, and whether maintenance has released it. */
async function truckCheck(tx: Tx, args: { companyId: string; vehicleId: string; lines: Array<{ productId: string; bags: number }> }) {
  const [profile, vehicle, products] = await Promise.all([
    tx.millingVehicleProfile.findUnique({ where: { equipmentId: args.vehicleId } }),
    tx.equipment.findUniqueOrThrow({ where: { id: args.vehicleId }, select: { equipmentCode: true } }),
    tx.product.findMany({ where: { id: { in: [...new Set(args.lines.map((line) => line.productId))] } }, select: { id: true, netWeightKg: true } }),
  ]);
  const loadKg = args.lines.reduce((sum, line) => sum.plus((products.find((product) => product.id === line.productId)?.netWeightKg ?? ZERO).times(line.bags)), ZERO);
  const availability = (await availabilityByCode(tx as unknown as Db, args.companyId, [vehicle.equipmentCode])).get(vehicle.equipmentCode) ?? "AVAILABLE";
  const capacityKg = profile?.capacityKg ?? null;
  return { loadKg, capacityKg, overBy: capacityKg && loadKg.gt(capacityKg) ? loadKg.minus(capacityKg) : null, released: availability === "AVAILABLE" };
}

/**
 * Stores loads the truck by batch: the bags of each product, from the batches
 * released (scanned or proposed, oldest first). The load equals the
 * deliveries plus the spares, and fits the truck.
 */
export async function loadTrip(db: Db, args: { actor: OrderActor; tripId: string; batches: Array<{ productId: string; lotId: string; bags: number }> }) {
  const { actor } = args;
  need(actor, "stock.move", "Only stores loads trucks.");
  for (const batch of args.batches) if (!Number.isInteger(batch.bags) || batch.bags <= 0) throw millRefusal("Bags of a batch are whole numbers above nothing.");
  const over = await db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "PLANNED") throw millRefusal(`${trip.code} is ${trip.status.toLowerCase()}.`);
    const need = requiredBags(trip);
    if (!need.size) throw millRefusal("Nothing is on the trip yet: assign orders or add spare bags first.");
    for (const [productId, bags] of need) {
      const loaded = args.batches.filter((batch) => batch.productId === productId).reduce((sum, batch) => sum + batch.bags, 0);
      if (loaded !== bags) throw millRefusal(`Load ${bags} bags of ${await productName(tx, productId)}: the deliveries and spares need that, and ${loaded} are entered.`);
    }
    const stray = args.batches.find((batch) => !need.has(batch.productId));
    if (stray) throw millRefusal(`${await productName(tx, stray.productId)} is on no delivery and no spare.`);

    const check = await truckCheck(tx, { companyId: actor.companyId, vehicleId: trip.vehicleId, lines: args.batches });
    if (check.overBy) return { trip, check };
    if (!check.released) throw millRefusal("The truck is not released for work; maintenance releases it first.");

    // The bags kept for the deliveries and spares give way to the batches actually loaded.
    await releaseFor(tx, actor.companyId, "MillingTripDeliveryLine", trip.deliveries.flatMap((delivery) => delivery.lines.map((line) => line.id)));
    await releaseFor(tx, actor.companyId, "MillingTripSpare", trip.spares.map((spare) => spare.id));
    const merged = new Map<string, { productId: string; lotId: string; bags: number }>();
    for (const batch of args.batches) {
      const key = batch.lotId;
      merged.set(key, { ...batch, bags: (merged.get(key)?.bags ?? 0) + batch.bags });
    }
    for (const batch of merged.values()) {
      const lot = await tx.millingLot.findFirst({ where: { id: batch.lotId, companyId: actor.companyId }, select: { code: true, productId: true, status: true } });
      if (!lot || lot.productId !== batch.productId) throw millRefusal("A batch is not of the product it is loaded as.");
      if (lot.status !== "AVAILABLE") throw millRefusal(`Batch ${lot.code} is not released.`);
      const line = await tx.millingDeliveryLine.create({ data: { deliveryId: trip.id, productId: batch.productId, lotId: batch.lotId, stockLocationId: trip.storeLocationId!, bags: batch.bags } });
      const reservation = await reserve(tx, { companyId: actor.companyId, userId: actor.userId, lotId: batch.lotId, stockLocationId: trip.storeLocationId!, quantity: batch.bags, sourceType: "MillingDeliveryLine", sourceId: line.id });
      await tx.millingDeliveryLine.update({ where: { id: line.id }, data: { reservationId: reservation.id } });
    }
    await tx.millingException.updateMany({
      where: { companyId: actor.companyId, targetType: TRIP_ENTITY, targetId: trip.id, type: "OVER_CAPACITY", status: "OPEN" },
      data: { status: "DECIDED", decision: "REDUCE_LOAD", decisionNote: `Loaded at ${check.loadKg.toFixed(0)} kg`, decidedById: actor.userId, decidedAt: new Date() },
    });
    await tx.millingDelivery.update({ where: { id: trip.id }, data: { status: "LOADED", loadKg: check.loadKg, loadedById: actor.userId, loadedAt: new Date() } });
    const batchCodes = await tx.millingLot.findMany({ where: { id: { in: [...merged.keys()] } }, select: { id: true, code: true } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "loaded", { loadKg: check.loadKg.toString(), batches: [...merged.values()].map((batch) => ({ ...batch, batch: batchCodes.find((lot) => lot.id === batch.lotId)?.code })) });
    return null;
  });
  if (over) {
    await db.$transaction(async (tx) => {
      const open = await tx.millingException.findFirst({ where: { companyId: actor.companyId, targetType: TRIP_ENTITY, targetId: over.trip.id, type: "OVER_CAPACITY", status: "OPEN" } });
      if (open) return;
      await raiseException(tx, {
        companyId: actor.companyId,
        raisedById: actor.userId,
        type: "OVER_CAPACITY",
        targetType: TRIP_ENTITY,
        targetId: over.trip.id,
        title: `${over.trip.code} is ${over.check.overBy!.toFixed(0)} kg over the truck's ${over.check.capacityKg!.toFixed(0)} kg`,
        allowedDecisions: ["REDUCE_LOAD"],
        severity: "HIGH",
      });
    });
    throw millRefusal(`The load is ${over.check.overBy!.toFixed(0)} kg over the truck's capacity. Take an order or spares off first.`);
  }
  return db.millingDelivery.findUniqueOrThrow({ where: { id: args.tripId }, include: { lines: true } });
}

/** Back to loading: the loaded batches give way, and the deliveries' and spares' bags are kept again, oldest first. */
export async function reopenLoad(db: Db, args: { actor: OrderActor; tripId: string }) {
  const { actor } = args;
  need(actor, "stock.move", "Only stores reopens a load.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "LOADED") throw millRefusal(`${trip.code} is ${trip.status.toLowerCase()}.`);
    await releaseFor(tx, actor.companyId, "MillingDeliveryLine", trip.lines.map((line) => line.id));
    await tx.millingDeliveryLine.deleteMany({ where: { deliveryId: trip.id } });
    for (const delivery of trip.deliveries.filter((entry) => entry.status !== "CANCELLED")) {
      for (const line of delivery.lines) await keepBags(tx, { companyId: actor.companyId, userId: actor.userId, storeId: trip.storeLocationId!, productId: line.productId, bags: line.bags, sourceType: "MillingTripDeliveryLine", sourceId: line.id });
    }
    for (const spare of trip.spares) await keepBags(tx, { companyId: actor.companyId, userId: actor.userId, storeId: trip.storeLocationId!, productId: spare.productId, bags: spare.bags, sourceType: "MillingTripSpare", sourceId: spare.id });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "load-reopened");
    return tx.millingDelivery.update({ where: { id: trip.id }, data: { status: "PLANNED", loadKg: ZERO, loadedById: null, loadedAt: null } });
  });
}

function checkReading(value: number, words: string) {
  if (!Number.isFinite(value) || value < 0) throw millRefusal(words);
}

/** Who drives: the trip's driver, or its rep when it has none. */
const driverOf = (trip: { driverId: string | null; salesRepId: string | null }) => trip.driverId ?? trip.salesRepId;

/** The trip's driver records fuel and odometer as it leaves; the time is the system's. Security approves it at the gate. */
export async function recordDriverOut(db: Db, args: { actor: OrderActor; tripId: string; fuelLitres: number; odometer: number }) {
  const { actor } = args;
  checkReading(args.fuelLitres, "Fuel is litres in the tank.");
  checkReading(args.odometer, "The odometer is kilometres.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (driverOf(trip) !== actor.userId) throw millRefusal(`Only ${trip.code}'s driver records its readings.`);
    if (trip.status !== "LOADED") throw millRefusal(trip.status === "PLANNED" ? `${trip.code} is not loaded yet.` : `${trip.code} has left.`);
    const updated = await tx.millingDelivery.update({ where: { id: trip.id }, data: { fuelOutLitres: D(args.fuelLitres), odometerOut: D(args.odometer), driverOutAt: new Date() } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "driver-out", { fuelLitres: args.fuelLitres, odometer: args.odometer });
    return updated;
  });
}

/**
 * Security approves the truck out at the gate. Only then does the trip go
 * Out: the loaded batches move from the store to the truck's location, still
 * the mill's stock. One dispatch log entry is written for each delivery.
 */
export async function approveGateOut(db: Db, args: { actor: OrderActor; tripId: string }) {
  const { actor } = args;
  need(actor, "gate.approve", "Only security approves trucks at the gate.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "LOADED") throw millRefusal(trip.status === "PLANNED" ? `${trip.code} is not loaded yet.` : `${trip.code} has left.`);
    if (!trip.driverOutAt) throw millRefusal(`The driver records fuel and odometer out before ${trip.code} is approved.`);
    await assertNotBlocked(tx, { companyId: actor.companyId, targetType: TRIP_ENTITY, targetId: trip.id });
    const check = await truckCheck(tx, { companyId: actor.companyId, vehicleId: trip.vehicleId, lines: trip.lines });
    if (check.overBy) throw millRefusal(`The load is ${check.overBy.toFixed(0)} kg over the truck's capacity.`);
    if (!check.released) throw millRefusal("The truck is not released for work.");
    const source = { companyId: actor.companyId, userId: actor.userId, sourceType: TRIP_ENTITY, sourceId: trip.id, reference: trip.code };
    for (const line of trip.lines) {
      if (line.reservationId) await releaseReservation(tx, { companyId: actor.companyId, reservationId: line.reservationId });
      await moveLot(tx, { ...source, lotId: line.lotId, fromLocationId: line.stockLocationId, toLocationId: trip.truckLocationId!, quantity: line.bags });
    }
    const updated = await tx.millingDelivery.update({ where: { id: trip.id }, data: { status: "OUT", dispatchedAt: new Date(), gateOutById: actor.userId } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "gate-out", { fuelLitres: trip.fuelOutLitres?.toString(), odometer: trip.odometerOut?.toString() });
    await writeDispatchLog(tx, { companyId: actor.companyId, actorId: actor.userId, tripId: trip.id });
    return updated;
  });
}

/** Dispatch log: one entry for each delivery, with everyone and everything on it. */
async function writeDispatchLog(tx: Tx, args: { companyId: string; actorId: string; tripId: string }) {
  const trip = await tx.millingDelivery.findUniqueOrThrow({ where: { id: args.tripId }, include: { lines: true, deliveries: { include: { lines: true } } } });
  const [vehicle, route, lots, orders] = await Promise.all([
    tx.equipment.findUnique({ where: { id: trip.vehicleId }, select: { equipmentCode: true, name: true, registrationNumber: true } }),
    trip.routeId ? tx.customerRoute.findUnique({ where: { id: trip.routeId }, select: { code: true, name: true } }) : null,
    tx.millingLot.findMany({ where: { id: { in: trip.lines.map((line) => line.lotId) } }, select: { id: true, code: true, productId: true } }),
    tx.millingCustomerOrder.findMany({ where: { id: { in: trip.deliveries.map((delivery) => delivery.orderId) } }, select: { id: true, code: true, marketingAgentId: true } }),
  ]);
  for (const delivery of trip.deliveries.filter((entry) => entry.status !== "CANCELLED")) {
    const order = orders.find((entry) => entry.id === delivery.orderId);
    await writePlatformAuditEvent(
      {
        companyId: args.companyId,
        actorId: args.actorId,
        eventType: "milling.dispatch.logged",
        entityType: TRIP_DELIVERY_ENTITY,
        entityId: delivery.id,
        payload: {
          trip: trip.code,
          truck: vehicle ? `${vehicle.equipmentCode} ${vehicle.registrationNumber ?? vehicle.name}` : null,
          driverId: trip.driverId,
          route: route?.code ?? null,
          customerId: delivery.customerId,
          order: order?.code ?? null,
          marketingAgentId: order?.marketingAgentId ?? null,
          salesRepId: trip.salesRepId,
          lines: delivery.lines.map((line) => ({ productId: line.productId, bags: line.bags, batches: lots.filter((lot) => lot.productId === line.productId).map((lot) => lot.code) })),
          readingsOut: { fuelLitres: trip.fuelOutLitres?.toString() ?? null, odometer: trip.odometerOut?.toString() ?? null, at: trip.driverOutAt?.toISOString() ?? null },
          gateOut: { by: trip.gateOutById, at: trip.dispatchedAt?.toISOString() ?? null },
        },
      },
      tx,
    );
  }
}

/** Back at the factory the driver records fuel and odometer in. Security approves the return. */
export async function recordDriverIn(db: Db, args: { actor: OrderActor; tripId: string; fuelLitres: number; odometer: number }) {
  const { actor } = args;
  checkReading(args.fuelLitres, "Fuel is litres in the tank.");
  checkReading(args.odometer, "The odometer is kilometres.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (driverOf(trip) !== actor.userId) throw millRefusal(`Only ${trip.code}'s driver records its readings.`);
    if (trip.status !== "OUT") throw millRefusal(`${trip.code} is not out.`);
    if (trip.odometerOut && D(args.odometer).lt(trip.odometerOut)) throw millRefusal("The odometer back is below the reading out.");
    const updated = await tx.millingDelivery.update({ where: { id: trip.id }, data: { fuelInLitres: D(args.fuelLitres), odometerIn: D(args.odometer), driverInAt: new Date() } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "driver-in", { fuelLitres: args.fuelLitres, odometer: args.odometer });
    return updated;
  });
}

/** Security approves the truck back in: the trip is Returned, with its distance and the fuel it used. */
export async function approveGateIn(db: Db, args: { actor: OrderActor; tripId: string }) {
  const { actor } = args;
  need(actor, "gate.approve", "Only security approves trucks at the gate.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "OUT") throw millRefusal(`${trip.code} is not out.`);
    if (!trip.driverInAt) throw millRefusal(`The driver records fuel and odometer in before ${trip.code} is approved back.`);
    // Fuel issued to the truck while it was out is used too.
    const issued = await tx.stockMovement.aggregate({ where: { equipmentId: trip.vehicleId, movementType: "ISSUE", createdAt: { gte: trip.dispatchedAt ?? trip.createdAt } }, _sum: { quantity: true } });
    const used = D(trip.fuelOutLitres ?? 0).minus(trip.fuelInLitres ?? 0).plus(issued._sum.quantity ?? 0);
    const updated = await tx.millingDelivery.update({ where: { id: trip.id }, data: { status: "RETURNED", returnedAt: new Date(), gateInById: actor.userId, fuelLitres: Prisma.Decimal.max(used, ZERO) } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "gate-in", { fuelLitres: trip.fuelInLitres?.toString(), odometer: trip.odometerIn?.toString(), fuelUsed: used.toString() });
    return updated;
  });
}

/** The manager cancels a trip before it leaves: every bag kept for it goes back to the store. */
export async function cancelTrip(db: Db, args: { actor: OrderActor; tripId: string; reason: string }) {
  const { actor } = args;
  need(actor, "delivery.manage", "Only the manager cancels trips.");
  if (args.reason.trim().length < 3) throw millRefusal("Say why the trip is cancelled.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (!["PLANNED", "LOADED"].includes(trip.status)) throw millRefusal(`${trip.code} has left; it is not cancelled.`);
    await releaseFor(tx, actor.companyId, "MillingDeliveryLine", trip.lines.map((line) => line.id));
    await releaseFor(tx, actor.companyId, "MillingTripDeliveryLine", trip.deliveries.flatMap((delivery) => delivery.lines.map((line) => line.id)));
    await releaseFor(tx, actor.companyId, "MillingTripSpare", trip.spares.map((spare) => spare.id));
    await tx.millingTripDelivery.updateMany({ where: { tripId: trip.id }, data: { status: "CANCELLED" } });
    const updated = await tx.millingDelivery.update({ where: { id: trip.id }, data: { status: "CANCELLED" } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "cancelled", undefined, args.reason);
    return updated;
  });
}

/** Which trips this person sees: the manager, stores, security and accounting all; a driver or a rep their own. */
export function tripScope(actor: OrderActor): Prisma.MillingDeliveryWhereInput {
  const has = rights(actor);
  if (has("delivery.manage") || has("stock.move") || has("gate.approve") || has("order.assign") || has("money.view")) return {};
  return { OR: [{ driverId: actor.userId }, { salesRepId: actor.userId }] };
}
