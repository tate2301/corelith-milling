/**
 * Migration witness for `20261129090000_milling_sale_returns`: a return is of
 * a delivery or a sale; each line gives back some bags, never fewer than one,
 * at a price of nothing or more; and a line's bags come back into a lot
 * exactly when they come back into stock.
 */
import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";

class RolledBack extends Error {}
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
const outcome = async (tx: Tx, write: () => Promise<unknown>) => {
  await tx.$executeRawUnsafe("SAVEPOINT witness");
  const result = await write().then(
    () => "stored",
    () => "refused",
  );
  await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT witness");
  return result;
};

describe("sale returns, as migrated", () => {
  it("keep returns and their lines to what the spec allows", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        const base = { companyId: "w", sourceId: "s", invoiceId: "i", reason: "Wet", createdById: "u" };
        expect(await outcome(tx, () => tx.millingSaleReturn.create({ data: { ...base, code: "RT-X", sourceType: "SELLER_TRIP" } }))).toBe("refused");
        const saved = await tx.millingSaleReturn.create({ data: { ...base, code: "RT-1", sourceType: "DELIVERY" } });
        const line = { returnId: saved.id, productId: "p", unitPrice: 6.06 };
        expect(await outcome(tx, () => tx.millingSaleReturnLine.create({ data: { ...line, bags: 3, disposition: "BACK", lotId: "l" } }))).toBe("stored");
        expect(await outcome(tx, () => tx.millingSaleReturnLine.create({ data: { ...line, bags: 2, disposition: "WRITE_OFF" } }))).toBe("stored");
        expect(await outcome(tx, () => tx.millingSaleReturnLine.create({ data: { ...line, bags: 0, disposition: "WRITE_OFF" } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingSaleReturnLine.create({ data: { ...line, bags: 1, disposition: "BACK" } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingSaleReturnLine.create({ data: { ...line, bags: 1, disposition: "WRITE_OFF", lotId: "l" } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingSaleReturnLine.create({ data: { ...line, bags: 1, disposition: "RESOLD" } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingSaleReturnLine.create({ data: { ...line, bags: 1, disposition: "WRITE_OFF", unitPrice: -1 } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingSaleReturn.create({ data: { ...base, code: "RT-1", sourceType: "SALE" } }))).toBe("refused");
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);
  });
});
