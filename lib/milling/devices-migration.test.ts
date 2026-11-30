/**
 * Migration witness for `20261130100000_milling_devices`: a device is kept
 * once per person and visitor id in a workspace, the same browser may be
 * another person's too, and it is never last seen before it was first seen.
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

describe("mill devices, as migrated", () => {
  it("keep one row per person and browser, seen in order", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        const base = { companyId: "w", userId: "u", visitorId: "3f9a1c0b7e2d4a5b", label: "Chrome on Android phone" };
        await tx.millingDevice.create({ data: base });
        expect(await outcome(tx, () => tx.millingDevice.create({ data: base }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingDevice.create({ data: { ...base, userId: "another" } }))).toBe("stored");
        expect(await outcome(tx, () => tx.millingDevice.create({ data: { ...base, companyId: "elsewhere" } }))).toBe("stored");
        expect(await outcome(tx, () => tx.millingDevice.create({ data: { ...base, visitorId: "b", firstSeen: new Date("2026-11-30"), lastSeen: new Date("2026-11-29") } }))).toBe("refused");
        expect(await outcome(tx, () => tx.millingDevice.create({ data: { ...base, visitorId: "c", lastIp: null } }))).toBe("stored");
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);
  });
});
