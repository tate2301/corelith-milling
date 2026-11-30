import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { recordStockMovement } from "@/lib/inventory/stock-movements";

import { recordOpeningStock } from "../stock/counts";
import { lotsAgainstCore } from "../stock/ledger";
import { makeMill, removeMill } from "../testing/fixture";
import { matchGateSales } from "./gate-sales";

let mill: Awaited<ReturnType<typeof makeMill>>;

beforeAll(async () => {
  mill = await makeMill("distribution");
  await recordOpeningStock(prisma, { companyId: mill.companyId, userId: mill.userId, productId: mill.product("MEAL-10"), stockLocationId: mill.location("FG"), quantity: 1000, lotCode: "FG-OLD" });
  await recordOpeningStock(prisma, { companyId: mill.companyId, userId: mill.userId, productId: mill.product("MEAL-10"), stockLocationId: mill.location("FG"), quantity: 600, lotCode: "FG-NEW" });
});
afterAll(async () => {
  await removeMill(mill.companyId);
});

const who = () => ({ companyId: mill.companyId, userId: mill.userId });

describe("gate sales", () => {
  it("matches till sales to the oldest lots once, keeping core and lots in step", async () => {
    const item = await prisma.inventoryItem.findFirstOrThrow({ where: { siteId: mill.siteId, productId: mill.product("MEAL-10") } });
    const sale = await recordStockMovement({
      companyId: mill.companyId,
      userId: mill.userId,
      itemId: item.id,
      movementType: "ISSUE",
      quantity: 40,
      unit: item.unit,
      reason: "SALE",
      reference: "SALE-1",
      sourceType: "STOCK_ISSUE",
    });
    expect(sale.movement.id).toBeTruthy();
    const before = (await lotsAgainstCore(prisma, mill.companyId, mill.siteId)).find((row) => row.productId === mill.product("MEAL-10"))!;
    expect(Number(before.notInALot)).toBe(-40);

    expect(await matchGateSales(prisma, who())).toEqual({ matched: 1, unmatchedQuantity: 0 });
    expect(await matchGateSales(prisma, who())).toEqual({ matched: 0, unmatchedQuantity: 0 });
    const after = (await lotsAgainstCore(prisma, mill.companyId, mill.siteId)).find((row) => row.productId === mill.product("MEAL-10"))!;
    expect(Number(after.notInALot)).toBe(0);
  });
});
