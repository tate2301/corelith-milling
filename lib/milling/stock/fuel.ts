import { randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { writePlatformAuditEvent } from "@/lib/audit/platform";

import { postFuelIssue } from "../books/stock-postings";
import { millRefusal } from "../errors";
import { issueOldestFirst, StockLedgerError } from "./ledger";

/**
 * Stores issues fuel to a machine (Grandmeal spec, Stores): litres off the
 * fuel's lots, oldest first, against the truck, the mill or the generator,
 * with its meter. The machine decides where it lands in profit and loss: a
 * truck is a distribution expense; the mill and the generator are cost of
 * sales. Fuel issued to a truck while it is out counts in its trip's fuel used.
 */

type Db = PrismaClient;
export const FUEL_ISSUE_ENTITY = "MillingFuelIssue";

export async function issueFuel(
  db: Db,
  args: { companyId: string; userId: string; equipmentId: string; productId: string; litres: number; meterReading?: number | null; at?: Date },
) {
  if (!(args.litres > 0)) throw millRefusal("Enter the litres issued.");
  if (args.meterReading !== null && args.meterReading !== undefined && !(args.meterReading >= 0)) throw millRefusal("The meter reads nothing or more.");
  const equipment = await db.equipment.findFirst({ where: { id: args.equipmentId, site: { companyId: args.companyId } }, select: { id: true, equipmentCode: true, name: true, siteId: true, meterType: true } });
  if (!equipment) throw millRefusal("Choose the machine the fuel went into.");
  if (args.meterReading !== null && args.meterReading !== undefined && equipment.meterType === "NONE") {
    throw millRefusal(`${equipment.equipmentCode} has no meter. Leave the reading blank, or set its meter under Maintenance.`);
  }
  const fuel = await db.product.findFirst({ where: { id: args.productId, companyId: args.companyId }, select: { id: true, name: true } });
  if (!fuel) throw millRefusal("Choose the fuel issued.");
  const issueId = randomUUID();
  const label = `${equipment.equipmentCode} ${equipment.name}`;
  await db.$transaction(async (tx) => {
    try {
      await issueOldestFirst(tx, {
        companyId: args.companyId,
        userId: args.userId,
        sourceType: FUEL_ISSUE_ENTITY,
        sourceId: issueId,
        reference: label,
        productId: fuel.id,
        quantity: new Prisma.Decimal(args.litres),
        reason: "FUEL_ISSUE",
        label: fuel.name,
        equipmentId: equipment.id,
        meterReading: args.meterReading ?? null,
      });
    } catch (error) {
      if (error instanceof StockLedgerError) throw millRefusal(error.message);
      throw error;
    }
    await writePlatformAuditEvent(
      { companyId: args.companyId, actorId: args.userId, eventType: "milling.fuel.issued", entityType: "Equipment", entityId: equipment.id, payload: { issueId, fuel: fuel.name, litres: args.litres, meterReading: args.meterReading ?? null } },
      tx,
    );
  });
  // Books after the stock: a posting that fails waits in Books under Needs posting.
  const posting = await postFuelIssue(db, { companyId: args.companyId, userId: args.userId, issueId, equipmentId: equipment.id, siteId: equipment.siteId, productId: fuel.id, litres: args.litres, at: args.at ?? new Date(), label }).catch((error: unknown) => ({ posted: false, error: error instanceof Error ? error.message : "Not posted" }));
  return { issueId, machine: label, litres: args.litres, posting };
}
