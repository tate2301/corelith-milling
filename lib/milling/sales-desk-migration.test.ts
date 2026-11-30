/**
 * Migration witness for `20261129120000_milling_sales_desk`: an order may name
 * a driver or none, and a short delivery's choice is one of selling the rest
 * elsewhere, sending it back to the store, or delivering it later.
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

describe("the sales desk, as migrated", () => {
  it("keeps an optional driver on an order, and only the three choices for bags not taken", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        const order = { companyId: "w", customerId: "c", createdById: "u" };
        expect(await outcome(tx, () => tx.millingCustomerOrder.create({ data: { ...order, code: "CO-1", driverId: "d" } }))).toBe("stored");
        expect(await outcome(tx, () => tx.millingCustomerOrder.create({ data: { ...order, code: "CO-2" } }))).toBe("stored");
        const trip = await tx.millingDelivery.create({ data: { companyId: "w", code: "T", vehicleId: "v", createdById: "u" } });
        const delivery = { companyId: "w", tripId: trip.id, orderId: "o", customerId: "c", assignedById: "u" };
        for (const shortAction of ["SELL_ELSEWHERE", "CLOSE_SHORT", "DELIVER_LATER"]) {
          expect(await outcome(tx, () => tx.millingTripDelivery.create({ data: { ...delivery, shortAction } })), shortAction).toBe("stored");
        }
        expect(await outcome(tx, () => tx.millingTripDelivery.create({ data: { ...delivery, shortAction: "GIVE_AWAY" } }))).toBe("refused");
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);
  });
});
