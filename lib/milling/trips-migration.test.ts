/**
 * Migration witness for `20261126150000_milling_trips`,
 * `20261126160000_milling_route_sales` and `20261126170000_milling_trip_close`:
 * the old trip statuses become the spec's, only the spec's statuses are
 * stored, a loaded batch need not name an order, route sales take any
 * payment, and counts and settlements stay sane.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";

const TRIPS = readFileSync(path.join(process.cwd(), "prisma/migrations/20261126150000_milling_trips/migration.sql"), "utf8");
const STATUS_UPDATES = TRIPS.split("\n").filter((line) => line.startsWith("UPDATE \"MillingDelivery\" SET \"status\""));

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

describe("trips, as migrated", () => {
  it("maps the old trip statuses", async () => {
    expect(STATUS_UPDATES.length).toBe(3);
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`ALTER TABLE "MillingDelivery" DROP CONSTRAINT "MillingDelivery_status_check"`);
        for (const [code, status] of [["A", "LOADING"], ["B", "DISPATCHED"], ["C", "DELIVERED"], ["D", "CLOSED"]] as const) {
          await tx.millingDelivery.create({ data: { companyId: "witness", code, vehicleId: "v", status, createdById: "u" } });
        }
        for (const statement of STATUS_UPDATES) await tx.$executeRawUnsafe(statement);
        const rows = await tx.millingDelivery.findMany({ where: { companyId: "witness" }, orderBy: { code: "asc" } });
        expect(rows.map((row) => row.status)).toEqual(["PLANNED", "OUT", "RETURNED", "CLOSED"]);
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);
  });

  it("keeps statuses, counts, sales and settlements to what the spec allows", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        expect(await outcome(tx, () => tx.millingDelivery.create({ data: { companyId: "w", code: "X", vehicleId: "v", status: "DISPATCHED", createdById: "u" } }))).toBe("refused");
        const trip = await tx.millingDelivery.create({ data: { companyId: "w", code: "T", vehicleId: "v", createdById: "u" } });
        expect(await outcome(tx, () => tx.millingDeliveryLine.create({ data: { deliveryId: trip.id, productId: "p", lotId: "l", stockLocationId: "s", bags: 10 } }))).toBe("stored");
        expect(await outcome(tx, () => tx.millingDeliveryLine.create({ data: { deliveryId: trip.id, productId: "p", lotId: "l", stockLocationId: "s", bags: 10, missingBags: -1 } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingDeliveryLine.create({ data: { deliveryId: trip.id, productId: "p", lotId: "l", stockLocationId: "s", bags: 10, missingSettlement: "FORGIVE" } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingTripSpare.create({ data: { tripId: trip.id, productId: "p", bags: 0 } }))).toBe("refused");
        const sale = { companyId: "w", siteId: "s", grossAmount: 10, totalAmount: 10, soldById: "u", routeTripId: trip.id, source: "ROUTE" };
        expect(await outcome(tx, () => tx.millingSale.create({ data: { ...sale, code: "S1", payment: "BANK" } }))).toBe("stored");
        expect(await outcome(tx, () => tx.millingSale.create({ data: { ...sale, code: "S2", payment: "CHEQUE" } }))).toBe("refused");
        const delivery = await tx.millingTripDelivery.create({ data: { companyId: "w", tripId: trip.id, orderId: "o", customerId: "c", assignedById: "u" } });
        expect(await outcome(tx, () => tx.millingTripDeliveryLine.create({ data: { deliveryId: delivery.id, orderLineId: "ol", productId: "p", bags: 5, deliveredBags: 6, unitPrice: 8 } }))).toBe("refused");
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);
  });
});
