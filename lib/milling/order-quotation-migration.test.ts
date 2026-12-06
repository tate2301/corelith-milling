/**
 * Migration witness for `20261206120000_milling_order_quotation`: an order may
 * carry a quotation or none, and no two orders share one.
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

describe("the order's quotation, as migrated", () => {
  it("lets any number of orders have none, and refuses two sharing one", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        const order = { companyId: "w", customerId: "c", createdById: "u" };
        expect(await outcome(tx, () => tx.millingCustomerOrder.create({ data: { ...order, code: "CO-1" } }))).toBe("stored");
        await tx.millingCustomerOrder.create({ data: { ...order, code: "CO-2" } });
        expect(await outcome(tx, () => tx.millingCustomerOrder.create({ data: { ...order, code: "CO-3" } }))).toBe("stored");
        await tx.millingCustomerOrder.create({ data: { ...order, code: "CO-4", quotationId: "q-1" } });
        expect(await outcome(tx, () => tx.millingCustomerOrder.create({ data: { ...order, code: "CO-5", quotationId: "q-1" } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingCustomerOrder.create({ data: { ...order, code: "CO-6", quotationId: "q-2" } }))).toBe("stored");
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);
  });
});
