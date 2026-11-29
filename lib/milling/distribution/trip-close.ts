import { Prisma, type PrismaClient } from "@prisma/client";

import type { BooksActor } from "@/lib/books/core/can-do";

import { can, millAccessFor, type MillCapability } from "../access/groups";
import { confirmPayment, openOn, postRouteSale, postTripDelivery } from "../books/trip-sales";
import { millRefusal } from "../errors";
import { issueFromLot, moveLot } from "../stock/ledger";
import type { OrderActor } from "./customer-orders";
import { TRIP_ENTITY, tripAudit, tripOrThrow } from "./trips-flow";

/**
 * Returns, the trip balance and close-out (Grandmeal spec, Stages 5 and 6).
 *
 * Once security clears the truck back in, stores counts the bags back by
 * product and batch. Bags back move from the truck to the store under the same
 * batch (they were never sold); damaged bags are written off with a reason;
 * what is neither is missing, flagged against the trip, its driver and its rep
 * for accounting to settle. The trip balances:
 *
 *   loaded = delivered + route sales + returned + damaged + missing
 *
 * A delivery closes only when accounting has the money: it confirms each
 * payment against the bank, EcoCash or the cash banked. Paid in full, the
 * delivery closes; paid short or on credit it stays Complete and the balance
 * stays in receivables. An order closes when all its deliveries are closed;
 * the trip closes once it balances, its missing bags are settled and every
 * delivery is closed or on account. A closed record is locked.
 */

type Db = PrismaClient;
const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
export const SETTLEMENTS = ["CHARGE_DRIVER", "CHARGE_REP", "WRITE_OFF"] as const;
export type Settlement = (typeof SETTLEMENTS)[number];

function need(actor: OrderActor, capability: MillCapability, words: string) {
  if (!can(millAccessFor(actor.role, actor.groups), capability)) throw millRefusal(words);
}

/** Loaded, delivered, route sales, returned, damaged and missing, by product. */
export async function tripBalance(db: Db | Prisma.TransactionClient, tripId: string) {
  const [lines, delivered, sold] = await Promise.all([
    db.millingDeliveryLine.findMany({ where: { deliveryId: tripId } }),
    db.millingTripDeliveryLine.findMany({ where: { delivery: { tripId, status: { not: "CANCELLED" } } }, select: { productId: true, deliveredBags: true } }),
    db.millingSaleLine.findMany({ where: { sale: { routeTripId: tripId, status: "SOLD" } }, select: { productId: true, bags: true } }),
  ]);
  const products = [...new Set(lines.map((line) => line.productId))];
  return products.map((productId) => {
    const mine = lines.filter((line) => line.productId === productId);
    const row = {
      productId,
      loaded: mine.reduce((sum, line) => sum + line.bags, 0),
      delivered: delivered.filter((line) => line.productId === productId).reduce((sum, line) => sum + (line.deliveredBags ?? 0), 0),
      routeSales: sold.filter((line) => line.productId === productId).reduce((sum, line) => sum + line.bags, 0),
      returned: mine.reduce((sum, line) => sum + line.returnedBags, 0),
      damaged: mine.reduce((sum, line) => sum + line.damagedBags, 0),
      missing: mine.reduce((sum, line) => sum + line.missingBags, 0),
    };
    return { ...row, balances: row.loaded === row.delivered + row.routeSales + row.returned + row.damaged + row.missing };
  });
}

/**
 * Stores counts the bags back, batch by batch: what came back and what was
 * damaged (with why). The rest of what is still on the truck is missing.
 */
export async function countBack(db: Db, args: { actor: OrderActor; tripId: string; batches: Array<{ lineId: string; returnedBags: number; damagedBags: number; damageReason?: string | null }> }) {
  const { actor } = args;
  need(actor, "stock.move", "Only stores counts bags back.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "RETURNED") throw millRefusal(trip.status === "OUT" ? `Security clears ${trip.code} back in first.` : `${trip.code} is ${trip.status.toLowerCase()}.`);
    if (trip.deliveries.some((delivery) => delivery.status === "ASSIGNED")) throw millRefusal("The rep records every delivery first, even one handed over short or not at all.");
    const source = { companyId: actor.companyId, userId: actor.userId, sourceType: TRIP_ENTITY, sourceId: trip.id, reference: trip.code };
    for (const line of trip.lines) {
      const entry = args.batches.find((row) => row.lineId === line.id);
      if (!entry) throw millRefusal("Count every batch on the truck.");
      for (const value of [entry.returnedBags, entry.damagedBags]) if (!Number.isInteger(value) || value < 0) throw millRefusal("Bags counted are whole numbers, nothing below zero.");
      const balance = await tx.millingLotBalance.findUnique({ where: { lotId_stockLocationId: { lotId: line.lotId, stockLocationId: trip.truckLocationId! } } });
      const onTruck = balance ? balance.quantity.toNumber() : 0;
      const lot = await tx.millingLot.findUniqueOrThrow({ where: { id: line.lotId }, select: { code: true } });
      if (entry.returnedBags + entry.damagedBags > onTruck) throw millRefusal(`Only ${onTruck} bags of batch ${lot.code} should be on the truck.`);
      if (entry.damagedBags > 0 && !entry.damageReason?.trim()) throw millRefusal(`Say why bags of batch ${lot.code} were damaged.`);
      const missing = onTruck - entry.returnedBags - entry.damagedBags;
      if (entry.returnedBags > 0) await moveLot(tx, { ...source, lotId: line.lotId, fromLocationId: trip.truckLocationId!, toLocationId: line.stockLocationId, quantity: entry.returnedBags });
      if (entry.damagedBags > 0) await issueFromLot(tx, { ...source, lotId: line.lotId, stockLocationId: trip.truckLocationId!, quantity: entry.damagedBags, reason: "WRITE_OFF" });
      if (missing > 0) await issueFromLot(tx, { ...source, lotId: line.lotId, stockLocationId: trip.truckLocationId!, quantity: missing, reason: "TRIP_MISSING" });
      await tx.millingDeliveryLine.update({ where: { id: line.id }, data: { returnedBags: entry.returnedBags, damagedBags: entry.damagedBags, damageReason: entry.damageReason?.trim() || null, missingBags: missing } });
    }
    const balance = await tripBalance(tx, trip.id);
    if (balance.some((row) => !row.balances)) throw millRefusal("The count does not balance against what was loaded, delivered and sold.");
    const updated = await tx.millingDelivery.update({ where: { id: trip.id }, data: { status: "BALANCED", countedById: actor.userId, balancedAt: new Date() } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "balanced", { balance });
    return updated;
  });
}

/** Accounting settles missing bags: charged to the driver, to the rep, or written off. */
export async function settleMissing(db: Db, args: { actor: OrderActor; lineId: string; settlement: Settlement; note: string }) {
  const { actor } = args;
  need(actor, "order.close", "Only accounting settles missing bags.");
  if (!SETTLEMENTS.includes(args.settlement)) throw millRefusal("Charge the driver, the rep, or write them off.");
  if (args.note.trim().length < 3) throw millRefusal("Say how it was settled.");
  return db.$transaction(async (tx) => {
    const line = await tx.millingDeliveryLine.findFirst({ where: { id: args.lineId, delivery: { companyId: actor.companyId } }, include: { delivery: true } });
    if (!line) throw millRefusal("That batch is not on a trip here.");
    if (!line.missingBags) throw millRefusal("No bags of that batch are missing.");
    if (line.delivery.status === "CLOSED") throw millRefusal(`${line.delivery.code} is closed.`);
    const updated = await tx.millingDeliveryLine.update({ where: { id: line.id }, data: { missingSettlement: args.settlement, missingSettledById: actor.userId, missingSettledAt: new Date() } });
    await tripAudit(tx, actor.companyId, actor.userId, line.deliveryId, "missing-settled", { lineId: line.id, bags: line.missingBags, settlement: args.settlement }, args.note);
    return updated;
  });
}

function booksActor(actor: OrderActor): BooksActor {
  return { companyId: actor.companyId, userId: actor.userId, role: actor.role } as BooksActor;
}

/**
 * Accounting confirms a delivery's payment: the amount that reached the
 * account. Paid in full, the delivery closes, and its order when all its
 * deliveries are closed. Paid short or on credit, it stays Complete.
 */
export async function closeTripDelivery(db: Db, args: { actor: OrderActor; deliveryId: string; amount?: number | null; bankAccountId?: string | null }) {
  const { actor } = args;
  need(actor, "order.close", "Only accounting closes deliveries.");
  const delivery = await db.millingTripDelivery.findFirst({ where: { id: args.deliveryId, companyId: actor.companyId }, include: { trip: { select: { code: true } } } });
  if (!delivery) throw millRefusal("That delivery is not in this workspace.");
  if (delivery.status !== "COMPLETE") throw millRefusal(delivery.status === "CLOSED" ? "That delivery is closed." : "The rep marks the delivery Complete first.");
  const invoiceId = delivery.invoiceId ?? (await postTripDelivery(db, { companyId: actor.companyId, userId: actor.userId, deliveryId: delivery.id }));
  if (invoiceId && args.amount && args.amount > 0) {
    if (!args.bankAccountId) throw millRefusal("Choose the money account the payment reached.");
    await confirmPayment(db, booksActor(actor), { invoiceId, customerId: delivery.customerId, amount: args.amount, bankAccountId: args.bankAccountId, reference: `Trip ${delivery.trip.code}` });
  }
  const open = invoiceId ? await openOn(db, invoiceId) : 0;
  return db.$transaction(async (tx) => {
    if (open > 0.005) {
      await tripAudit(tx, actor.companyId, actor.userId, delivery.tripId, "payment-confirmed", { deliveryId: delivery.id, amount: args.amount ?? 0, open });
      return { ...(await tx.millingTripDelivery.findUniqueOrThrow({ where: { id: delivery.id } })), open };
    }
    const closed = await tx.millingTripDelivery.update({ where: { id: delivery.id }, data: { status: "CLOSED", closedById: actor.userId, closedAt: new Date() } });
    await tripAudit(tx, actor.companyId, actor.userId, delivery.tripId, "delivery-closed", { deliveryId: delivery.id, from: "COMPLETE", to: "CLOSED" });
    const order = await tx.millingCustomerOrder.findUniqueOrThrow({ where: { id: delivery.orderId } });
    const openDeliveries = await tx.millingTripDelivery.count({ where: { orderId: order.id, status: { in: ["ASSIGNED", "COMPLETE"] } } });
    if (order.status === "COMPLETE" && !openDeliveries) {
      await tx.millingCustomerOrder.update({ where: { id: order.id }, data: { status: "CLOSED", closedAt: new Date(), closedById: actor.userId } });
      await tripAudit(tx, actor.companyId, actor.userId, delivery.tripId, "order-closed", { orderId: order.id, from: "COMPLETE", to: "CLOSED" });
    }
    return { ...closed, open: 0 };
  });
}

/** Accounting confirms a route sale's money, posting it to Books first when it is not there yet. */
export async function confirmRouteSale(db: Db, args: { actor: OrderActor; saleId: string; amount: number; bankAccountId: string }) {
  const { actor } = args;
  need(actor, "order.close", "Only accounting confirms payments.");
  const sale = await db.millingSale.findFirst({ where: { id: args.saleId, companyId: actor.companyId, source: "ROUTE", status: "SOLD" } });
  if (!sale) throw millRefusal("That route sale is not in this workspace.");
  const invoiceId = sale.invoiceId ?? (await postRouteSale(db, { companyId: actor.companyId, userId: actor.userId, saleId: sale.id }));
  if (!invoiceId) throw millRefusal("That sale has nothing to post.");
  const invoice = await db.salesInvoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { customerId: true } });
  const receipts = await confirmPayment(db, booksActor(actor), { invoiceId, customerId: invoice.customerId, amount: args.amount, bankAccountId: args.bankAccountId, reference: sale.code });
  await db.millingSale.update({ where: { id: sale.id }, data: { booksReference: [sale.booksReference, receipts].filter(Boolean).join(", ") } });
  return { open: await openOn(db, invoiceId) };
}

/** The trip closes once it balances, its missing bags are settled, and every delivery is closed or on account. Then it is locked. */
export async function closeTrip(db: Db, args: { actor: OrderActor; tripId: string }) {
  const { actor } = args;
  need(actor, "order.close", "Only accounting closes trips.");
  return db.$transaction(async (tx) => {
    const trip = await tripOrThrow(tx, actor.companyId, args.tripId);
    if (trip.status !== "BALANCED") throw millRefusal(trip.status === "CLOSED" ? `${trip.code} is closed.` : "Stores counts the bags back and the trip balances first.");
    if (trip.lines.some((line) => line.missingBags > 0 && !line.missingSettlement)) throw millRefusal("Settle the missing bags first.");
    const unposted = trip.deliveries.filter((delivery) => delivery.status === "COMPLETE" && !delivery.invoiceId && (delivery.amountDue ?? D(0)).gt(0));
    if (unposted.length) throw millRefusal("A delivery is not in Books yet; post it from Awaiting close.");
    const updated = await tx.millingDelivery.update({ where: { id: trip.id }, data: { status: "CLOSED", closedAt: new Date() } });
    await tripAudit(tx, actor.companyId, actor.userId, trip.id, "closed", { onAccount: trip.deliveries.filter((delivery) => delivery.status === "COMPLETE").length });
    return updated;
  });
}
