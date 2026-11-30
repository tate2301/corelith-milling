/**
 * The sales desk end to end: marketing logs a buyer's order; the accountant
 * or a manager assigns it to a rep and, if wanted, a driver; the rep follows
 * it up and goes out. A buyer who takes 80 of 100 bags closes the order at 80;
 * the rep chooses what happens to the other 20: sold to another customer on
 * the same trip, or sent back to the store, counted in at the end of the trip.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/prisma";

import { recordOpeningStock } from "../stock/counts";
import { makeMill, removeMill } from "../testing/fixture";
import { assignOrderRep, logCustomerOrder, markOrderOngoing, type OrderActor } from "./customer-orders";
import { countBack } from "./trip-close";
import { deliverOnTrip, repBoard, routeSale, sparesLeft } from "./trip-route";
import { approveGateIn, approveGateOut, assignOrderToTrip, loadProposal, loadTrip, planTrip, recordDriverIn, recordDriverOut } from "./trips-flow";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let mill: Awaited<ReturnType<typeof makeMill>>;
const people: Record<string, OrderActor> = {};
const MEAL = () => mill.product("MEAL-10");
let truckId = "";

async function person(key: string, role: "CLERK" | "FINANCE_OFFICER", groups: string[]) {
  const user = await prisma.user.create({ data: { name: key, email: `${key}-${Date.now()}@x.test`, role, companyId: mill.companyId } });
  for (const groupCode of groups) await prisma.millingGroupMember.create({ data: { companyId: mill.companyId, userId: user.id, groupCode } });
  people[key] = { companyId: mill.companyId, userId: user.id, role, groups };
}

/** A logged order of 100 bags, assigned to the rep (and the driver, when given), confirmed and out on a trip with only a rep. */
async function outWithOrder(buyer: string, driver: boolean) {
  const customer = await prisma.customer.create({ data: { companyId: mill.companyId, name: buyer } });
  const order = await logCustomerOrder(prisma, { actor: people.marketing!, customerId: customer.id, lines: [{ productId: MEAL(), bags: 100 }] });
  await assignOrderRep(prisma, { actor: people.manager!, orderId: order.id, salesRepId: people.rep!.userId, driverId: driver ? people.driver!.userId : null });
  await markOrderOngoing(prisma, { actor: people.rep!, orderId: order.id });
  const trip = await planTrip(prisma, { actor: people.manager!, vehicleId: truckId, salesRepId: people.rep!.userId, dispatchDate: "2026-11-29" });
  await assignOrderToTrip(prisma, { actor: people.accountant!, tripId: trip.id, orderId: order.id });
  const proposal = await loadProposal(prisma, mill.companyId, trip.id);
  await loadTrip(prisma, { actor: people.stores!, tripId: trip.id, batches: proposal.flatMap((row) => row.batches.map((batch) => ({ productId: row.productId, lotId: batch.lotId, bags: batch.bags }))) });
  const planned = await prisma.millingDelivery.findUniqueOrThrow({ where: { id: trip.id } });
  // The trip takes the order's driver when it has none; without one, the rep drives.
  const drives = planned.driverId ? people.driver! : people.rep!;
  await recordDriverOut(prisma, { actor: drives, tripId: trip.id, fuelLitres: 80, odometer: 1000 });
  await approveGateOut(prisma, { actor: people.security!, tripId: trip.id });
  const delivery = await prisma.millingTripDelivery.findFirstOrThrow({ where: { tripId: trip.id }, include: { lines: true } });
  return { orderId: order.id, trip: planned, delivery, drives };
}

beforeAll(async () => {
  mill = await makeMill("sales-desk");
  await prisma.product.update({ where: { id: MEAL() }, data: { standardPrice: 8 } });
  await recordOpeningStock(prisma, { companyId: mill.companyId, userId: mill.userId, productId: MEAL(), stockLocationId: mill.location("FG"), quantity: 300, lotCode: "GM-S" });
  await person("marketing", "CLERK", ["MARKETING"]);
  await person("manager", "CLERK", ["MANAGEMENT"]);
  await person("accountant", "FINANCE_OFFICER", ["ACCOUNTANT"]);
  await person("stores", "CLERK", ["STORES"]);
  await person("driver", "CLERK", ["DRIVER"]);
  await person("rep", "CLERK", ["SALES_REP"]);
  await person("security", "CLERK", ["SECURITY"]);
  truckId = (await prisma.equipment.findFirstOrThrow({ where: { siteId: mill.siteId, equipmentCode: "UD-1" } })).id;
});
afterAll(async () => {
  await prisma.millingSale.deleteMany({ where: { companyId: mill.companyId } });
  await prisma.millingDelivery.deleteMany({ where: { companyId: mill.companyId } });
  await prisma.millingCustomerOrigin.deleteMany({ where: { companyId: mill.companyId } });
  await prisma.salesReceipt.deleteMany({ where: { companyId: mill.companyId } }).catch(() => undefined);
  await prisma.salesInvoice.deleteMany({ where: { companyId: mill.companyId } }).catch(() => undefined);
  await removeMill(mill.companyId).catch(() => undefined);
});

describe("assigning a logged order", () => {
  it("is the accountant's or a manager's, to a rep and an optional driver; never marketing's", async () => {
    const customer = await prisma.customer.create({ data: { companyId: mill.companyId, name: "Glen View Store" } });
    const order = await logCustomerOrder(prisma, { actor: people.marketing!, customerId: customer.id, lines: [{ productId: MEAL(), bags: 10 }] });
    await expect(assignOrderRep(prisma, { actor: people.marketing!, orderId: order.id, salesRepId: people.rep!.userId })).rejects.toThrow("Only the accountant or a manager");
    await expect(assignOrderRep(prisma, { actor: people.manager!, orderId: order.id, salesRepId: people.rep!.userId, driverId: people.rep!.userId })).rejects.toThrow("Driver group");
    const assigned = await assignOrderRep(prisma, { actor: people.manager!, orderId: order.id, salesRepId: people.rep!.userId });
    expect([assigned.salesRepId, assigned.driverId]).toEqual([people.rep!.userId, null]);
    const withDriver = await assignOrderRep(prisma, { actor: people.accountant!, orderId: order.id, salesRepId: people.rep!.userId, driverId: people.driver!.userId });
    expect(withDriver.driverId).toBe(people.driver!.userId);
  });
});

describe("a buyer who takes 80 of 100 bags", () => {
  it("closes the order at 80, and the other 20 can be sold to another customer on the trip", async () => {
    const { orderId, trip, delivery, drives } = await outWithOrder("Mbare Wholesale", true);
    expect(drives.userId).toBe(people.driver!.userId);
    expect((await repBoard(prisma, people.rep!)).trip?.id).toBe(trip.id);
    await deliverOnTrip(prisma, { actor: people.rep!, tripId: trip.id, deliveryId: delivery.id, lines: [{ lineId: delivery.lines[0]!.id, deliveredBags: 80 }], payment: "CASH", shortAction: "SELL_ELSEWHERE" });
    expect((await prisma.millingCustomerOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("COMPLETE");
    expect((await sparesLeft(prisma, trip.id)).get(MEAL())).toBe(20);
    await expect(routeSale(prisma, { actor: people.rep!, tripId: trip.id, newCustomer: { name: "Chitungwiza Tuck Shop" }, lines: [{ productId: MEAL(), bags: 21 }], payment: "CASH" })).rejects.toThrow("Only 20 bags");
    const sale = await routeSale(prisma, { actor: people.rep!, tripId: trip.id, newCustomer: { name: "Chitungwiza Tuck Shop" }, lines: [{ productId: MEAL(), bags: 20 }], payment: "CASH" });
    expect(Number(sale.totalAmount)).toBe(160);
    expect((await sparesLeft(prisma, trip.id)).get(MEAL()) ?? 0).toBe(0);
  });

  it("can send the other 20 back to the store instead: not for sale, counted in when the truck is back", async () => {
    const { orderId, trip, delivery, drives } = await outWithOrder("Highfield Store", false);
    // No driver on the order or the trip: the rep drove.
    expect(drives.userId).toBe(people.rep!.userId);
    await deliverOnTrip(prisma, { actor: people.rep!, tripId: trip.id, deliveryId: delivery.id, lines: [{ lineId: delivery.lines[0]!.id, deliveredBags: 80 }], payment: "CASH", shortAction: "CLOSE_SHORT" });
    expect((await prisma.millingCustomerOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("COMPLETE");
    expect((await sparesLeft(prisma, trip.id)).get(MEAL()) ?? 0).toBe(0);
    await expect(routeSale(prisma, { actor: people.rep!, tripId: trip.id, newCustomer: { name: "Anyone" }, lines: [{ productId: MEAL(), bags: 1 }], payment: "CASH" })).rejects.toThrow("free to sell");
    await recordDriverIn(prisma, { actor: drives, tripId: trip.id, fuelLitres: 50, odometer: 1080 });
    await approveGateIn(prisma, { actor: people.security!, tripId: trip.id });
    const before = await prisma.millingLotBalance.aggregate({ where: { companyId: mill.companyId, stockLocationId: mill.location("FG") }, _sum: { quantity: true } });
    const lines = await prisma.millingDeliveryLine.findMany({ where: { deliveryId: trip.id } });
    await countBack(prisma, { actor: people.stores!, tripId: trip.id, batches: lines.map((line) => ({ lineId: line.id, returnedBags: 20, damagedBags: 0 })) });
    const after = await prisma.millingLotBalance.aggregate({ where: { companyId: mill.companyId, stockLocationId: mill.location("FG") }, _sum: { quantity: true } });
    expect(Number(after._sum.quantity) - Number(before._sum.quantity)).toBe(20);
  });
});
