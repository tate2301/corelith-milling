/**
 * Grandmeal's trip from plan to close (docs/milling/grandmeal-workflow.md,
 * Stages 3 to 6), each step by the person the spec names: the manager plans,
 * the accountant assigns, stores loads by batch, the driver records readings,
 * security clears the gate, the rep delivers and sells spares, stores counts
 * back, accounting closes. Stock follows: store to truck at the gate, off the
 * truck at the customer, back to the store under the same batch.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/prisma";

import { recordOpeningStock } from "../stock/counts";
import { makeMill, removeMill } from "../testing/fixture";
import { ongoingOrder } from "../testing/orders";
import type { OrderActor } from "./customer-orders";
import { closeTrip, closeTripDelivery, countBack, settleMissing, tripBalance } from "./trip-close";
import { deliverOnTrip, repBoard, routeSale } from "./trip-route";
import {
  approveGateIn,
  approveGateOut,
  assignOrderToTrip,
  cancelTrip,
  loadProposal,
  loadTrip,
  planTrip,
  recordDriverIn,
  recordDriverOut,
  setTripSpares,
  tripScope,
} from "./trips-flow";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let mill: Awaited<ReturnType<typeof makeMill>>;
const people: Record<string, OrderActor> = {};
let truckId = "";
let routeId = "";
let shops: string[] = [];
let cashId = "";
const MEAL = () => mill.product("MEAL-10");
const at = async (location: string, code: string) => {
  const balance = await prisma.millingLotBalance.findFirst({ where: { companyId: mill.companyId, stockLocationId: location, lot: { code } } });
  return balance ? Number(balance.quantity) - Number(balance.reserved) : 0;
};

async function person(key: string, role: "CLERK" | "FINANCE_OFFICER", groups: string[]) {
  const user = await prisma.user.create({ data: { name: key, email: `${key}-${Date.now()}@x.test`, role, companyId: mill.companyId } });
  for (const groupCode of groups) await prisma.millingGroupMember.create({ data: { companyId: mill.companyId, userId: user.id, groupCode } });
  people[key] = { companyId: mill.companyId, userId: user.id, role, groups };
}

beforeAll(async () => {
  mill = await makeMill("trip-pipeline");
  await prisma.product.update({ where: { id: MEAL() }, data: { standardPrice: 8 } });
  await recordOpeningStock(prisma, { companyId: mill.companyId, userId: mill.userId, productId: MEAL(), stockLocationId: mill.location("FG"), quantity: 100, lotCode: "GM-A" });
  await prisma.millingLot.update({ where: { companyId_code: { companyId: mill.companyId, code: "GM-A" } }, data: { producedAt: new Date("2026-11-01") } });
  await recordOpeningStock(prisma, { companyId: mill.companyId, userId: mill.userId, productId: MEAL(), stockLocationId: mill.location("FG"), quantity: 100, lotCode: "GM-B" });
  await person("manager", "CLERK", ["MANAGEMENT"]);
  await person("accountant", "FINANCE_OFFICER", ["ACCOUNTANT"]);
  await person("stores", "CLERK", ["STORES"]);
  await person("driver", "CLERK", ["DRIVER"]);
  await person("rep", "CLERK", ["SALES_REP"]);
  await person("otherRep", "CLERK", ["SALES_REP"]);
  await person("security", "CLERK", ["SECURITY"]);
  truckId = (await prisma.equipment.findFirstOrThrow({ where: { siteId: mill.siteId, equipmentCode: "UD-1" } })).id;
  await prisma.millingVehicleProfile.update({ where: { equipmentId: truckId }, data: { capacityKg: 8000 } });
  routeId = (await prisma.customerRoute.create({ data: { companyId: mill.companyId, code: "R-MAZ", name: "Mazowe", visitDays: [2] } })).id;
  shops = [];
  for (const [index, name] of ["Mazowe Spar", "Concession Store"].entries()) {
    shops.push((await prisma.customer.create({ data: { companyId: mill.companyId, name, routeId, routeStop: index + 1 } })).id);
  }
  cashId = (await prisma.bankAccount.create({ data: { companyId: mill.companyId, name: "Cash banked", kind: "CASH", currency: "USD" } })).id;
});
afterAll(async () => {
  const where = { companyId: mill.companyId };
  await prisma.millingSale.deleteMany({ where });
  await prisma.millingDelivery.deleteMany({ where });
  await prisma.millingCustomerOrigin.deleteMany({ where });
  await prisma.salesReceipt.deleteMany({ where }).catch(() => undefined);
  await prisma.salesInvoice.deleteMany({ where }).catch(() => undefined);
  await prisma.customer.updateMany({ where, data: { routeId: null } });
  await prisma.customerRoute.deleteMany({ where });
  await removeMill(mill.companyId).catch(() => undefined);
});

describe("a load over the truck", () => {
  it("is refused and raised for management; under capacity it loads", async () => {
    const small = (await prisma.equipment.findFirstOrThrow({ where: { siteId: mill.siteId, equipmentCode: "HYU-1" } })).id;
    await prisma.millingVehicleProfile.update({ where: { equipmentId: small }, data: { capacityKg: 100 } });
    const trip = await planTrip(prisma, { actor: people.manager!, vehicleId: small, driverId: people.driver!.userId, salesRepId: people.rep!.userId, dispatchDate: "2026-11-26" });
    await setTripSpares(prisma, { actor: people.manager!, tripId: trip.id, spares: [{ productId: MEAL(), bags: 20 }] });
    const [row] = await loadProposal(prisma, mill.companyId, trip.id);
    const batches = row!.batches.map((batch) => ({ productId: MEAL(), lotId: batch.lotId, bags: batch.bags }));
    await expect(loadTrip(prisma, { actor: people.stores!, tripId: trip.id, batches })).rejects.toThrow("100 kg over the truck's capacity");
    expect(await prisma.millingException.count({ where: { targetId: trip.id, type: "OVER_CAPACITY", status: "OPEN" } })).toBe(1);
    await setTripSpares(prisma, { actor: people.manager!, tripId: trip.id, spares: [{ productId: MEAL(), bags: 10 }] });
    const [smaller] = await loadProposal(prisma, mill.companyId, trip.id);
    await loadTrip(prisma, { actor: people.stores!, tripId: trip.id, batches: smaller!.batches.map((batch) => ({ productId: MEAL(), lotId: batch.lotId, bags: batch.bags })) });
    expect(await prisma.millingException.count({ where: { targetId: trip.id, type: "OVER_CAPACITY", status: "OPEN" } })).toBe(0);
    await cancelTrip(prisma, { actor: people.manager!, tripId: trip.id, reason: "Test only" });
  });
});

describe("a trip, plan to close", () => {
  let tripId = "";
  let fullOrder = "";
  let shortOrder = "";

  it("is planned by the manager with a driver and a sales rep", async () => {
    const plan = { vehicleId: truckId, driverId: people.driver!.userId, salesRepId: people.rep!.userId, routeId, dispatchDate: "2026-11-26" };
    await expect(planTrip(prisma, { actor: people.stores!, ...plan })).rejects.toThrow("Only the manager");
    await expect(planTrip(prisma, { actor: people.manager!, ...plan, driverId: people.rep!.userId })).rejects.toThrow("Driver group");
    const trip = await planTrip(prisma, { actor: people.manager!, ...plan });
    tripId = trip.id;
    expect(trip.status).toBe("PLANNED");
    expect(trip.truckLocationId).toBeTruthy();
  });

  it("gets Ongoing orders on its route from the accountant, and spare bags from the manager", async () => {
    fullOrder = (await ongoingOrder(prisma, { companyId: mill.companyId, userId: mill.userId, customerId: shops[0]!, lines: [{ productId: MEAL(), bags: 60 }] })).id;
    shortOrder = (await ongoingOrder(prisma, { companyId: mill.companyId, userId: mill.userId, customerId: shops[1]!, lines: [{ productId: MEAL(), bags: 40 }] })).id;
    const offRoute = await prisma.customer.create({ data: { companyId: mill.companyId, name: "Elsewhere" } });
    const stray = (await ongoingOrder(prisma, { companyId: mill.companyId, userId: mill.userId, customerId: offRoute.id, lines: [{ productId: MEAL(), bags: 5 }] })).id;
    await expect(assignOrderToTrip(prisma, { actor: people.stores!, tripId, orderId: fullOrder })).rejects.toThrow("Only the accountant or a manager");
    await expect(assignOrderToTrip(prisma, { actor: people.accountant!, tripId, orderId: stray })).rejects.toThrow("not on this trip's route");
    await assignOrderToTrip(prisma, { actor: people.accountant!, tripId, orderId: fullOrder });
    await assignOrderToTrip(prisma, { actor: people.accountant!, tripId, orderId: shortOrder });
    await expect(assignOrderToTrip(prisma, { actor: people.accountant!, tripId, orderId: shortOrder })).rejects.toThrow("already on");
    await setTripSpares(prisma, { actor: people.manager!, tripId, spares: [{ productId: MEAL(), bags: 20 }] });
    // Kept oldest first: all of GM-A, then 20 of GM-B.
    expect([await at(mill.location("FG"), "GM-A"), await at(mill.location("FG"), "GM-B")]).toEqual([0, 80]);
  });

  it("is loaded by stores by batch, oldest proposed first, to exactly the deliveries and spares", async () => {
    const proposal = await loadProposal(prisma, mill.companyId, tripId);
    expect(proposal).toEqual([expect.objectContaining({ productId: MEAL(), bags: 120, batches: [expect.objectContaining({ code: "GM-A", bags: 100 }), expect.objectContaining({ code: "GM-B", bags: 20 })] })]);
    const batches = proposal[0]!.batches.map((batch) => ({ productId: MEAL(), lotId: batch.lotId, bags: batch.bags }));
    await expect(loadTrip(prisma, { actor: people.manager!, tripId, batches })).rejects.toThrow("Only stores");
    await expect(loadTrip(prisma, { actor: people.stores!, tripId, batches: batches.slice(0, 1) })).rejects.toThrow("Load 120 bags");
    const loaded = await loadTrip(prisma, { actor: people.stores!, tripId, batches });
    expect(loaded.status).toBe("LOADED");
    expect(Number(loaded.loadKg)).toBe(1200);
  });

  it("leaves only after the driver's readings and security's approval; the bags move to the truck", async () => {
    await expect(approveGateOut(prisma, { actor: people.security!, tripId })).rejects.toThrow("driver records fuel and odometer out");
    await expect(recordDriverOut(prisma, { actor: people.rep!, tripId, fuelLitres: 180, odometer: 15200 })).rejects.toThrow("driver records");
    await recordDriverOut(prisma, { actor: people.driver!, tripId, fuelLitres: 180, odometer: 15200 });
    await expect(approveGateOut(prisma, { actor: people.stores!, tripId })).rejects.toThrow("Only security");
    const out = await approveGateOut(prisma, { actor: people.security!, tripId });
    expect(out.status).toBe("OUT");
    expect([await at(out.truckLocationId!, "GM-A"), await at(out.truckLocationId!, "GM-B")]).toEqual([100, 20]);
    expect(await prisma.platformAuditEvent.count({ where: { companyId: mill.companyId, eventType: "milling.dispatch.logged" } })).toBe(2);
  });

  it("shows the rep only their trip, and delivers full and short", async () => {
    expect(await prisma.millingDelivery.count({ where: { companyId: mill.companyId, ...tripScope(people.otherRep!) } })).toBe(0);
    expect((await repBoard(prisma, people.otherRep!)).trip).toBeNull();
    const board = await repBoard(prisma, people.rep!);
    expect(board.stops?.map((stop) => [stop.customer, stop.lines[0]!.bags])).toEqual([["Mazowe Spar", 60], ["Concession Store", 40]]);
    expect(board.spares).toEqual([expect.objectContaining({ bags: 20 })]);
    const [first, second] = board.stops!;
    await expect(deliverOnTrip(prisma, { actor: people.otherRep!, tripId, deliveryId: first!.id, lines: [{ lineId: first!.lines[0]!.id, deliveredBags: 60 }], payment: "CASH" })).rejects.toThrow("another rep's trip");
    await deliverOnTrip(prisma, { actor: people.rep!, tripId, deliveryId: first!.id, lines: [{ lineId: first!.lines[0]!.id, deliveredBags: 60 }], payment: "CASH", clientRequestId: "dev-1" });
    // Queued twice offline: made once.
    await deliverOnTrip(prisma, { actor: people.rep!, tripId, deliveryId: first!.id, lines: [{ lineId: first!.lines[0]!.id, deliveredBags: 60 }], payment: "CASH", clientRequestId: "dev-1" });
    expect((await prisma.millingCustomerOrder.findUniqueOrThrow({ where: { id: fullOrder } })).status).toBe("COMPLETE");
    await expect(deliverOnTrip(prisma, { actor: people.rep!, tripId, deliveryId: second!.id, lines: [{ lineId: second!.lines[0]!.id, deliveredBags: 30 }], payment: "ECOCASH" })).rejects.toThrow("sell the rest to another customer, send them back to the store, or deliver them later");
    await deliverOnTrip(prisma, { actor: people.rep!, tripId, deliveryId: second!.id, lines: [{ lineId: second!.lines[0]!.id, deliveredBags: 30 }], payment: "ECOCASH", paidAmount: 240, shortAction: "DELIVER_LATER" });
    expect((await prisma.millingCustomerOrder.findUniqueOrThrow({ where: { id: shortOrder } })).status).toBe("ONGOING");
  });

  it("sells spare bags to a new customer, never more than are left", async () => {
    const sale = await routeSale(prisma, { actor: people.rep!, tripId, newCustomer: { name: "Glendale Tuck Shop", phone: "+263772111222" }, lines: [{ productId: MEAL(), bags: 15 }], payment: "CASH", clientRequestId: "dev-2" });
    expect([sale.source, Number(sale.totalAmount)]).toEqual(["ROUTE", 120]);
    expect(await prisma.millingCustomerOrigin.count({ where: { companyId: mill.companyId, tripId, addedById: people.rep!.userId } })).toBe(1);
    await expect(routeSale(prisma, { actor: people.rep!, tripId, lines: [{ productId: MEAL(), bags: 10 }], payment: "CASH" })).rejects.toThrow("Only 5 bags of Mealie meal 10 kg are free to sell");
  });

  it("comes back in after the driver's readings and security's approval, with the fuel it used", async () => {
    await expect(approveGateIn(prisma, { actor: people.security!, tripId })).rejects.toThrow("driver records fuel and odometer in");
    await expect(recordDriverIn(prisma, { actor: people.driver!, tripId, fuelLitres: 100, odometer: 15000 })).rejects.toThrow("below the reading out");
    await recordDriverIn(prisma, { actor: people.driver!, tripId, fuelLitres: 120, odometer: 15342 });
    const back = await approveGateIn(prisma, { actor: people.security!, tripId });
    expect([back.status, Number(back.fuelLitres)]).toEqual(["RETURNED", 60]);
  });

  it("balances when stores counts back: returned to the store under the same batch, damaged written off, the rest missing", async () => {
    const trip = await prisma.millingDelivery.findUniqueOrThrow({ where: { id: tripId }, include: { lines: { orderBy: { bags: "desc" } } } });
    // 120 loaded: 60 + 30 delivered and 15 sold, oldest first, leave 15 of GM-B on the truck.
    const [a, b] = trip.lines;
    await expect(countBack(prisma, { actor: people.stores!, tripId, batches: [{ lineId: a!.id, returnedBags: 0, damagedBags: 0 }, { lineId: b!.id, returnedBags: 12, damagedBags: 2 }] })).rejects.toThrow("Say why");
    const balanced = await countBack(prisma, { actor: people.stores!, tripId, batches: [{ lineId: a!.id, returnedBags: 0, damagedBags: 0 }, { lineId: b!.id, returnedBags: 12, damagedBags: 2, damageReason: "Torn in the rain" }] });
    expect(balanced.status).toBe("BALANCED");
    expect(await tripBalance(prisma, tripId)).toEqual([{ productId: MEAL(), loaded: 120, delivered: 90, routeSales: 15, returned: 12, damaged: 2, missing: 1, balances: true }]);
    expect(await at(mill.location("FG"), "GM-B")).toBe(92);
  });

  it("closes deliveries once accounting has the money, then the trip once missing bags are settled", async () => {
    const [full, short] = await prisma.millingTripDelivery.findMany({ where: { tripId }, orderBy: { stop: "asc" } });
    await expect(closeTripDelivery(prisma, { actor: people.rep!, deliveryId: full!.id })).rejects.toThrow("Only accounting");
    const closed = await closeTripDelivery(prisma, { actor: people.accountant!, deliveryId: full!.id, amount: 480, bankAccountId: cashId });
    expect(closed.status).toBe("CLOSED");
    expect((await prisma.millingCustomerOrder.findUniqueOrThrow({ where: { id: fullOrder } })).status).toBe("CLOSED");
    // Paid short: stays Complete, its balance in receivables.
    const partly = await closeTripDelivery(prisma, { actor: people.accountant!, deliveryId: short!.id, amount: 200, bankAccountId: cashId });
    expect([partly.status, partly.open]).toEqual(["COMPLETE", 40]);
    await expect(closeTrip(prisma, { actor: people.accountant!, tripId })).rejects.toThrow("Settle the missing bags");
    const line = await prisma.millingDeliveryLine.findFirstOrThrow({ where: { deliveryId: tripId, missingBags: { gt: 0 } } });
    await settleMissing(prisma, { actor: people.accountant!, lineId: line.id, settlement: "CHARGE_DRIVER", note: "One bag short at the count" });
    expect((await closeTrip(prisma, { actor: people.accountant!, tripId })).status).toBe("CLOSED");
  });
});
