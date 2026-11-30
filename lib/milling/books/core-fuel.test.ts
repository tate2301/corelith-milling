/**
 * Fuel issued from core's Stores screen: core posts it to consumables (5100)
 * and leaves the mill's lots alone. The sweep moves each issue to where its
 * machine says (a truck to fuel, 5500; the mill to cost of sales, 5000) and
 * takes its litres off the lots, once, however often it runs.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createJournalEntryFromSource } from "@/lib/accounting/posting";
import { recordStockMovement } from "@/lib/inventory/stock-movements";
import { prisma } from "@/lib/prisma";

import { recordOpeningStock } from "../stock/counts";
import { issueFuel } from "../stock/fuel";
import { makeMill, removeMill } from "../testing/fixture";
import { CORE_FUEL_ISSUE, postCoreFuelIssues, reclassSourceId } from "./core-fuel";

let mill: Awaited<ReturnType<typeof makeMill>>;
const who = () => ({ companyId: mill.companyId, userId: mill.userId });
const machine = (code: string) => prisma.equipment.findFirstOrThrow({ where: { siteId: mill.siteId, equipmentCode: code }, select: { id: true } });

/** What core's Stores issue does: the movement, then its journal, with no subtype. */
async function storesIssue(equipmentCode: string, litres: number) {
  const item = await prisma.inventoryItem.findFirstOrThrow({ where: { siteId: mill.siteId, productId: mill.product("DIESEL") } });
  const { movement } = await recordStockMovement({
    ...who(),
    itemId: item.id,
    movementType: "ISSUE",
    quantity: litres,
    unit: item.unit,
    equipmentId: (await machine(equipmentCode)).id,
    sourceType: "STOCK_ISSUE",
    sourceId: null,
    reason: null,
    reference: null,
  });
  const amount = litres * Number(item.unitCost);
  await createJournalEntryFromSource({ companyId: mill.companyId, sourceType: "STOCK_ISSUE", sourceId: movement.id, entryDate: new Date(), description: `Stock issue - ${item.name}`, createdById: mill.userId, amount, netAmount: amount, taxAmount: 0, grossAmount: amount });
  return movement.id;
}

/** Net debit by account across the movement's journals, core's and the mill's. */
async function net(movementId: string) {
  const lines = await prisma.journalLine.findMany({
    where: { entry: { companyId: mill.companyId, sourceId: { in: [movementId, reclassSourceId(movementId)] } } },
    select: { debit: true, credit: true, account: { select: { code: true } } },
  });
  const sums: Record<string, number> = {};
  for (const line of lines) sums[line.account.code] = Math.round(((sums[line.account.code] ?? 0) + line.debit - line.credit) * 100) / 100;
  return sums;
}

const dieselInLots = async () =>
  Number((await prisma.millingLotBalance.aggregate({ where: { companyId: mill.companyId, lot: { productId: mill.product("DIESEL") } }, _sum: { quantity: true } }))._sum.quantity ?? 0);

beforeAll(async () => {
  mill = await makeMill("core-fuel");
  await recordOpeningStock(prisma, { ...who(), productId: mill.product("DIESEL"), stockLocationId: mill.location("FG"), quantity: 400, lotCode: "OPEN-DIESEL" });
  await prisma.inventoryItem.updateMany({ where: { siteId: mill.siteId, productId: mill.product("DIESEL") }, data: { unitCost: 1.5 } });
});
afterAll(async () => {
  await removeMill(mill.companyId);
});

describe("fuel issued in core's Stores", () => {
  it("is posted by its machine and taken off the lots, once", async () => {
    const truck = await storesIssue("UD-1", 40);
    const plant = await storesIssue("RM", 10);
    // Until the sweep, core's rule leaves it in consumables and the lots still hold it.
    expect(await net(truck)).toEqual({ "1200": -60, "5100": 60 });
    expect(await dieselInLots()).toBe(400);

    const first = await postCoreFuelIssues(prisma, who());
    expect(first).toEqual({ reclassified: 2, matched: 2, unmatchedLitres: 0, failed: [] });
    expect(await net(truck)).toEqual({ "1200": -60, "5100": 0, "5500": 60 });
    expect(await net(plant)).toEqual({ "1200": -15, "5100": 0, "5000": 15 });
    expect(await dieselInLots()).toBe(350);
    const moved = await prisma.millingLotMovement.findMany({ where: { companyId: mill.companyId, sourceType: CORE_FUEL_ISSUE }, select: { reason: true, stockMovementId: true } });
    expect(moved.map((row) => row.stockMovementId).sort()).toEqual([truck, plant].sort());
    expect(moved.every((row) => row.reason === "FUEL_ISSUE")).toBe(true);

    // Again: nothing more posts and nothing more comes off the lots.
    expect(await postCoreFuelIssues(prisma, who())).toEqual({ reclassified: 0, matched: 0, unmatchedLitres: 0, failed: [] });
    expect(await net(truck)).toEqual({ "1200": -60, "5100": 0, "5500": 60 });
    expect(await dieselInLots()).toBe(350);
    const event = await prisma.platformAuditEvent.findFirstOrThrow({ where: { companyId: mill.companyId, eventType: "milling.fuel.stores-issues-posted" } });
    expect(JSON.parse(event.payloadJson ?? "{}")).toMatchObject({ reclassified: 2, matchedToLots: 2 });
  });

  it("leaves the mill's own fuel issues alone", async () => {
    const own = await issueFuel(prisma, { ...who(), equipmentId: (await machine("RM")).id, productId: mill.product("DIESEL"), litres: 5 });
    expect(own.posting.posted).toBe(true);
    expect(await postCoreFuelIssues(prisma, who())).toEqual({ reclassified: 0, matched: 0, unmatchedLitres: 0, failed: [] });
    expect(await dieselInLots()).toBe(345);
  });
});
