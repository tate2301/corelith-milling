/**
 * The mill's stock in Books (Grandmeal spec, What each event posts): a run
 * moves its inputs through work in progress into finished goods at bag cost;
 * a sale's bags go to cost of sales; damaged bags are written off; missing
 * bags are written off or owed back by staff; fuel lands by its machine.
 * Each posts once, however often it is asked.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";

import { recordProductionRun } from "../production/runs";
import { recordOpeningStock } from "../stock/counts";
import { issueFuel } from "../stock/fuel";
import { makeMill, removeMill } from "../testing/fixture";
import { setCostTreatment } from "./cost-treatment";
import { postMissingSettlement, postProductionRun, postSaleCost, postTripDamage } from "./stock-postings";

let mill: Awaited<ReturnType<typeof makeMill>>;
const who = () => ({ companyId: mill.companyId, userId: mill.userId });

/** A journal's lines as "code Dr|Cr amount", for the source it was posted for. */
async function journal(sourceType: string, sourceId: string) {
  const entry = await prisma.journalEntry.findFirst({ where: { companyId: mill.companyId, sourceType: sourceType as never, sourceId }, include: { lines: { include: { account: { select: { code: true } } } } } });
  if (!entry) return null;
  return entry.lines.map((line) => `${line.account.code} ${line.debit > 0 ? "Dr" : "Cr"} ${(line.debit || line.credit).toFixed(2)}`).sort();
}
const machine = (code: string) => prisma.equipment.findFirstOrThrow({ where: { siteId: mill.siteId, equipmentCode: code }, select: { id: true } });

beforeAll(async () => {
  mill = await makeMill("stock-postings");
  await prisma.millingPackRecipe.update({ where: { packedProductId: mill.product("MEAL-10") }, data: { bulkProductId: mill.product("MAIZE"), kgPerBag: 11, threadPerBag: null } });
  for (const [code, quantity, cost] of [["MAIZE", 5000, 0.3], ["BAG-10", 500, 0.2], ["DIESEL", 400, 1.5]] as const) {
    await recordOpeningStock(prisma, { ...who(), productId: mill.product(code), stockLocationId: mill.location("FG"), quantity, lotCode: `OPEN-${code}` });
    await prisma.inventoryItem.updateMany({ where: { siteId: mill.siteId, productId: mill.product(code) }, data: { unitCost: cost } });
  }
  await setCostTreatment(prisma, { ...who(), mayCost: true, productId: mill.product("MAIZE"), treatment: "COST_OF_SALES" });
  await setCostTreatment(prisma, { ...who(), mayCost: true, productId: mill.product("BAG-10"), treatment: "OPERATING_EXPENSE" });
});
afterAll(async () => {
  await prisma.millingDeliveryLine.deleteMany({ where: { delivery: { companyId: mill.companyId } } });
  await prisma.millingDelivery.deleteMany({ where: { companyId: mill.companyId } });
  await removeMill(mill.companyId);
});

describe("a production run in Books", () => {
  it("moves the cost-of-sales inputs through work in progress, expenses the rest, and costs the bags", async () => {
    const run = await recordProductionRun(prisma, { ...who(), productId: mill.product("MEAL-10"), bags: 100, batchNumber: "GM-1", producedOn: "2026-11-25", stockLocationId: mill.location("FG") });
    // Bag cost is the maize only (1,100 kg at 0.30): the bags are an operating expense.
    expect(Number(run.bagCost)).toBeCloseTo(3.3, 4);
    const first = await postProductionRun(prisma, { ...who(), runId: run.id });
    expect(first.every((outcome) => outcome.posted)).toBe(true);
    expect(await journal("PRODUCTION_ISSUE", run.id)).toEqual(["1200 Cr 330.00", "1210 Dr 330.00"]);
    expect(await journal("PRODUCTION_OUTPUT", run.id)).toEqual(["1200 Dr 330.00", "1210 Cr 330.00"]);
    expect(await journal("STOCK_ISSUE", run.id)).toEqual(["1200 Cr 20.00", "5100 Dr 20.00"]);
    // The finished bags carry the bag cost, to sell at.
    const line = await prisma.inventoryItem.findFirstOrThrow({ where: { siteId: mill.siteId, productId: mill.product("MEAL-10") } });
    expect(Number(line.unitCost)).toBeCloseTo(3.3, 2);
    // Asked again, nothing more posts.
    const again = await postProductionRun(prisma, { ...who(), runId: run.id });
    expect(again.map((outcome) => outcome.entryId)).toEqual(first.map((outcome) => outcome.entryId));
  });
});

describe("a sale in Books", () => {
  it("sends its bags to cost of sales at their cost, once", async () => {
    const sale = await prisma.millingSale.create({
      data: { companyId: mill.companyId, siteId: mill.siteId, code: "S-COST-1", source: "OFFICE", payment: "CASH", grossAmount: 80, totalAmount: 80, soldById: mill.userId, lines: { create: [{ productId: mill.product("MEAL-10"), bags: 10, unitPrice: 8, amount: 80 }] } },
    });
    const first = await postSaleCost(prisma, { ...who(), saleId: sale.id });
    expect(first.posted).toBe(true);
    expect(await journal("STOCK_ISSUE", sale.id)).toEqual(["1200 Cr 33.00", "5000 Dr 33.00"]);
    expect((await postSaleCost(prisma, { ...who(), saleId: sale.id })).entryId).toBe(first.entryId);
  });
});

describe("a trip's losses in Books", () => {
  it("writes off damaged bags, and missing bags as settled", async () => {
    const trip = await prisma.millingDelivery.create({ data: { companyId: mill.companyId, code: "T-LOSS", vehicleId: (await machine("UD-1")).id, createdById: mill.userId, truckLocationId: mill.location("FG"), status: "BALANCED" } });
    const lot = await prisma.millingLot.findFirstOrThrow({ where: { companyId: mill.companyId, code: "GM-1" } });
    const line = await prisma.millingDeliveryLine.create({
      data: { deliveryId: trip.id, productId: mill.product("MEAL-10"), lotId: lot.id, stockLocationId: mill.location("FG"), bags: 20, returnedBags: 15, damagedBags: 2, damageReason: "Torn", missingBags: 3 },
    });
    await postTripDamage(prisma, { ...who(), tripId: trip.id });
    expect(await journal("STOCK_ADJUSTMENT", `${line.id}:damaged`)).toEqual(["1200 Cr 6.60", "5410 Dr 6.60"]);

    // Not yet settled: nothing posts for the missing bags.
    expect((await postMissingSettlement(prisma, { ...who(), lineId: line.id })).posted).toBe(false);
    await prisma.millingDeliveryLine.update({ where: { id: line.id }, data: { missingSettlement: "CHARGE_DRIVER", missingSettledAt: new Date() } });
    await postMissingSettlement(prisma, { ...who(), lineId: line.id });
    expect(await journal("STOCK_ADJUSTMENT", `${line.id}:missing`)).toEqual(["1150 Dr 9.90", "1200 Cr 9.90"]);
  });
});

describe("fuel in Books", () => {
  it("lands by the machine: a truck to fuel expense, the mill to cost of sales", async () => {
    await expect(issueFuel(prisma, { ...who(), equipmentId: (await machine("RM")).id, productId: mill.product("DIESEL"), litres: 5, meterReading: 10 })).rejects.toThrow("RM has no meter");
    await prisma.equipment.update({ where: { id: (await machine("UD-1")).id }, data: { meterType: "KM" } });
    const truck = await issueFuel(prisma, { ...who(), equipmentId: (await machine("UD-1")).id, productId: mill.product("DIESEL"), litres: 40, meterReading: 120450 });
    const plant = await issueFuel(prisma, { ...who(), equipmentId: (await machine("RM")).id, productId: mill.product("DIESEL"), litres: 10 });
    expect([truck.posting.posted, plant.posting.posted]).toEqual([true, true]);
    expect(await journal("STOCK_ISSUE", truck.issueId)).toEqual(["1200 Cr 60.00", "5500 Dr 60.00"]);
    expect(await journal("STOCK_ISSUE", plant.issueId)).toEqual(["1200 Cr 15.00", "5000 Dr 15.00"]);
    // Core keeps the machine and its meter on the movement, so the trip's fuel used counts it.
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { equipmentId: (await machine("UD-1")).id, movementType: "ISSUE" } });
    expect([Number(movement.quantity), Number(movement.meterReading)]).toEqual([40, 120450]);
  });

  it("refuses more than the lots hold, naming the fuel", async () => {
    await expect(issueFuel(prisma, { ...who(), equipmentId: (await machine("UD-1")).id, productId: mill.product("DIESEL"), litres: 1000 })).rejects.toThrow("Not enough Diesel");
  });
});
