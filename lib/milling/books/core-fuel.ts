import { Prisma, type PrismaClient } from "@prisma/client";

import { writeMillAuditEvent } from "../audit/write";
import { matchCoreIssue } from "../stock/ledger";
import { millSite } from "../stock/views";
import { fuelTreatment } from "./cost-treatment";
import { postMill, type MillPosting } from "./stock-postings";

/**
 * Fuel issued from core's Stores screen, put right for the mill.
 *
 * Core's Stores issue posts every issue the same way: `STOCK_ISSUE`, keyed by
 * its movement, to its default rule, consumables (5100) against stock. The
 * mill's own fuel sheet posts by the machine instead (`postFuelIssue`): a
 * truck to fuel (5500), the mill or the generator to cost of sales (5000).
 * Core's routes never call mill code, so a fuel issue made in Stores stays in
 * 5100, and off the mill's lots, until this sweep runs.
 *
 * The sweep takes each fuel issue to a machine at the mill's site that the
 * mill did not make, and, once each:
 *
 *   - takes its litres off the fuel's lots, oldest first, as gate sales are
 *     (`matchCoreIssue`), so the lots agree with core's stock again;
 *   - posts a reclassification for the amount core debited to 5100: Dr 5500
 *     or 5000 by the machine, Cr 5100, keyed `<movement id>:reclass`, which
 *     the posting engine makes once.
 *
 * It runs from "Post Stores fuel" on Cost treatments and each time Awaiting
 * close loads. It reads two indexed queries when there is nothing to do.
 */

type Db = PrismaClient;
export const CORE_FUEL_ISSUE = "CoreFuelIssue";
const CONSUMABLES = "5100";
const LIMIT = 2000;

export const reclassSourceId = (movementId: string) => `${movementId}:reclass`;

export type CoreFuelSweep = { reclassified: number; matched: number; unmatchedLitres: number; failed: Array<{ issue: string; error: string }> };

export async function postCoreFuelIssues(db: Db, args: { companyId: string; userId: string }): Promise<CoreFuelSweep> {
  const outcome: CoreFuelSweep = { reclassified: 0, matched: 0, unmatchedLitres: 0, failed: [] };
  const site = await millSite(db, args.companyId);
  if (!site) return outcome;
  const items = await db.inventoryItem.findMany({ where: { siteId: site.id, category: { equals: "FUEL", mode: "insensitive" } }, select: { id: true, productId: true } });
  if (!items.length) return outcome;
  // Core's Stores issue has no source document; the mill's own fuel issue keys its movement by the issue.
  // The newest first, so issues already put right never crowd out new ones; then worked oldest first.
  const issues = (
    await db.stockMovement.findMany({
      where: { itemId: { in: items.map((item) => item.id) }, movementType: "ISSUE", equipmentId: { not: null }, sourceId: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, itemId: true, quantity: true, equipmentId: true },
      take: LIMIT,
    })
  ).reverse();
  if (!issues.length) return outcome;
  const ids = issues.map((issue) => issue.id);
  const [lotRows, coreEntries, reclassed, machines] = await Promise.all([
    db.millingLotMovement.findMany({ where: { companyId: args.companyId, stockMovementId: { in: ids } }, select: { stockMovementId: true, sourceType: true } }),
    db.journalEntry.findMany({
      where: { companyId: args.companyId, sourceType: "STOCK_ISSUE", sourceId: { in: ids }, status: "POSTED" },
      select: { sourceId: true, entryDate: true, lines: { select: { debit: true, account: { select: { code: true } } } } },
    }),
    db.journalEntry.findMany({ where: { companyId: args.companyId, sourceType: "STOCK_ADJUSTMENT", sourceId: { in: ids.map(reclassSourceId) } }, select: { sourceId: true } }),
    db.equipment.findMany({ where: { id: { in: issues.map((issue) => issue.equipmentId!) }, site: { companyId: args.companyId } }, select: { id: true, equipmentCode: true, name: true, kind: true, category: true } }),
  ]);
  // A lot movement of any other kind means the mill made this movement itself.
  const theMills = new Set(lotRows.filter((row) => row.sourceType !== CORE_FUEL_ISSUE).map((row) => row.stockMovementId));
  const matched = new Set(lotRows.filter((row) => row.sourceType === CORE_FUEL_ISSUE).map((row) => row.stockMovementId));
  const posted = new Set(reclassed.map((row) => row.sourceId));

  for (const issue of issues) {
    if (theMills.has(issue.id)) continue;
    const machine = machines.find((row) => row.id === issue.equipmentId);
    if (!machine) continue;
    const label = `${machine.equipmentCode} ${machine.name}`;
    const productId = items.find((item) => item.id === issue.itemId)?.productId;
    if (productId && !matched.has(issue.id)) {
      const left = await db.$transaction((tx) =>
        matchCoreIssue(tx, { companyId: args.companyId, userId: args.userId, productId, quantity: issue.quantity.abs(), stockMovementId: issue.id, reference: issue.id, reason: "FUEL_ISSUE", sourceType: CORE_FUEL_ISSUE }),
      );
      outcome.matched += 1;
      outcome.unmatchedLitres += left.toNumber();
    }
    if (posted.has(reclassSourceId(issue.id))) continue;
    const entry = coreEntries.find((row) => row.sourceId === issue.id);
    // What core put in consumables is what moves out; a chart that sent it elsewhere is left alone.
    const amount = (entry?.lines ?? []).filter((line) => line.account.code === CONSUMABLES).reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0));
    if (!entry || amount.lte(0)) continue;
    const kind: MillPosting = fuelTreatment(machine) === "OPERATING_EXPENSE" ? "FUEL_RECLASS_TRUCK" : "FUEL_RECLASS_PLANT";
    const result = await postMill(db, kind, { companyId: args.companyId, userId: args.userId, sourceId: reclassSourceId(issue.id), date: entry.entryDate, description: `Fuel to ${label}, issued in Stores: out of consumables`, amount });
    if (result.posted) outcome.reclassified += 1;
    else outcome.failed.push({ issue: label, error: result.error ?? "Not posted" });
  }
  if (outcome.reclassified || outcome.matched) {
    await writeMillAuditEvent({
      companyId: args.companyId,
      actorId: args.userId,
      eventType: "milling.fuel.stores-issues-posted",
      payload: { reclassified: outcome.reclassified, matchedToLots: outcome.matched, litresNotInALot: outcome.unmatchedLitres, failed: outcome.failed.length },
    });
  }
  return outcome;
}
