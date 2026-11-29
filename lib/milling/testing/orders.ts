import type { PrismaClient } from "@prisma/client";

import { assignOrderRep, logCustomerOrder, markOrderOngoing, type OrderActor, type OrderLineInput } from "../distribution/customer-orders";
import { countBack } from "../distribution/trip-close";
import { deliverOnTrip } from "../distribution/trip-route";
import { approveGateIn, approveGateOut, assignOrderToTrip, loadProposal, loadTrip, planTrip, recordDriverIn, recordDriverOut } from "../distribution/trips-flow";

/** The fixture's owner (SUPERADMIN) as an order actor: every mill right. */
export function ownerActor(who: { companyId: string; userId: string }): OrderActor {
  return { companyId: who.companyId, userId: who.userId, role: "SUPERADMIN", groups: [] };
}

/** An order taken through the pipeline to Ongoing: logged, assigned to the owner as rep, and confirmed. */
export async function ongoingOrder(db: PrismaClient, args: { companyId: string; userId: string; customerId: string; lines: OrderLineInput[] }) {
  const actor = ownerActor(args);
  await db.millingGroupMember.upsert({
    where: { userId_groupCode: { userId: args.userId, groupCode: "SALES_REP" } },
    create: { companyId: args.companyId, userId: args.userId, groupCode: "SALES_REP" },
    update: {},
  });
  const order = await logCustomerOrder(db, { actor, customerId: args.customerId, lines: args.lines });
  await assignOrderRep(db, { actor, orderId: order.id, salesRepId: args.userId });
  await markOrderOngoing(db, { actor, orderId: order.id });
  return db.millingCustomerOrder.findUniqueOrThrow({ where: { id: order.id }, include: { lines: true } });
}

/**
 * Take Ongoing orders through a whole trip as the fixture's owner (who is put
 * in the Driver and Sales rep groups): planned, assigned, loaded oldest first,
 * cleared out, every bag delivered, cleared back in, counted back.
 */
export async function deliverOnATrip(db: PrismaClient, args: { companyId: string; userId: string; vehicleId: string; orderIds: string[]; payment?: "CASH" | "ON_ACCOUNT" }) {
  const actor = ownerActor(args);
  for (const groupCode of ["DRIVER", "SALES_REP"]) {
    await db.millingGroupMember.upsert({ where: { userId_groupCode: { userId: args.userId, groupCode } }, create: { companyId: args.companyId, userId: args.userId, groupCode }, update: {} });
  }
  const trip = await planTrip(db, { actor, vehicleId: args.vehicleId, driverId: args.userId, salesRepId: args.userId, dispatchDate: new Date().toISOString().slice(0, 10) });
  for (const orderId of args.orderIds) await assignOrderToTrip(db, { actor, tripId: trip.id, orderId });
  const proposal = await loadProposal(db, args.companyId, trip.id);
  await loadTrip(db, { actor, tripId: trip.id, batches: proposal.flatMap((row) => row.batches.map((batch) => ({ productId: row.productId, lotId: batch.lotId, bags: batch.bags }))) });
  await recordDriverOut(db, { actor, tripId: trip.id, fuelLitres: 100, odometer: 100 });
  await approveGateOut(db, { actor, tripId: trip.id });
  const deliveries = await db.millingTripDelivery.findMany({ where: { tripId: trip.id }, include: { lines: true } });
  for (const delivery of deliveries) {
    await deliverOnTrip(db, { actor, tripId: trip.id, deliveryId: delivery.id, lines: delivery.lines.map((line) => ({ lineId: line.id, deliveredBags: line.bags })), payment: args.payment ?? "ON_ACCOUNT" });
  }
  await recordDriverIn(db, { actor, tripId: trip.id, fuelLitres: 60, odometer: 160 });
  await approveGateIn(db, { actor, tripId: trip.id });
  const lines = await db.millingDeliveryLine.findMany({ where: { deliveryId: trip.id } });
  await countBack(db, { actor, tripId: trip.id, batches: lines.map((line) => ({ lineId: line.id, returnedBags: 0, damagedBags: 0 })) });
  return db.millingDelivery.findUniqueOrThrow({ where: { id: trip.id } });
}
