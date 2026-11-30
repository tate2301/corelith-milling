import { Prisma, type AccountingSourceType, type PrismaClient } from "@prisma/client";

import { createJournalEntryFromSource } from "@/lib/accounting/posting";
import { ensureAccountingDefaults } from "@/lib/accounting/bootstrap";

import { fuelTreatment, treatmentsOf } from "./cost-treatment";

/**
 * The mill's stock in Books (Grandmeal spec, What each event posts). Every
 * movement that touches money posts by itself; nobody re-keys it.
 *
 *   Production run       work in progress up, inputs down; finished goods up
 *                        at bag cost, work in progress down. An input treated
 *                        as an operating expense goes to consumables instead.
 *   Sale (delivery,      cost of sales up, finished goods down, at the bag's
 *   route, office)       moving average cost. The sale itself is the invoice.
 *   Damaged bags         write-off expense up, finished goods down.
 *   Missing bags         written off: as damaged. Charged to the driver or
 *                        rep: owed back by staff, finished goods down.
 *   Fuel to a machine    a truck: fuel, an operating expense. The mill or the
 *                        generator: cost of sales.
 *   Bags given back      cost of sales reversed: into stock, or to write-offs.
 *                        The credit note itself is Books' own (returns.ts).
 *   Fuel issued in       core posts it to consumables; the mill moves it out
 *   core's Stores        to fuel or cost of sales by the machine (core-fuel.ts).
 *
 * Each posts through core's posting engine, once per source: posting again is
 * a no-op, and one that fails (a closed period, a missing account) is listed
 * in Books under Needs posting and retried there.
 *
 * The mill's own rules sit beside core's defaults, chosen by the event's
 * category, so the mill's fuel and losses land where its accounts say.
 */

type Db = PrismaClient;
const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
const ZERO = D(0);

export const MILL_POSTINGS = {
  COST_OF_SALES: { sourceType: "STOCK_ISSUE", name: "Mill: cost of bags sold", debit: "5000" },
  RUN_EXPENSE: { sourceType: "STOCK_ISSUE", name: "Mill: run input expensed", debit: "5100" },
  FUEL_TRUCK: { sourceType: "STOCK_ISSUE", name: "Mill: fuel to a truck", debit: "5500" },
  FUEL_PLANT: { sourceType: "STOCK_ISSUE", name: "Mill: fuel to the mill or generator", debit: "5000" },
  WRITE_OFF: { sourceType: "STOCK_ADJUSTMENT", name: "Mill: bags written off", debit: "5410" },
  CHARGED: { sourceType: "STOCK_ADJUSTMENT", name: "Mill: bags charged to staff", debit: "1150" },
  // Bags given back after a sale: their cost comes off cost of sales, into stock or to write-offs.
  RETURN_BACK: { sourceType: "STOCK_RECEIPT", name: "Mill: bags back after a sale", debit: "1200", credit: "5000" },
  RETURN_WRITE_OFF: { sourceType: "STOCK_ADJUSTMENT", name: "Mill: bags given back and written off", debit: "5410", credit: "5000" },
  // Fuel issued in core's Stores lands in consumables; these move it to where the machine says (core-fuel.ts).
  FUEL_RECLASS_TRUCK: { sourceType: "STOCK_ADJUSTMENT", name: "Mill: Stores fuel to a truck, out of consumables", debit: "5500", credit: "5100" },
  FUEL_RECLASS_PLANT: { sourceType: "STOCK_ADJUSTMENT", name: "Mill: Stores fuel to the mill or generator, out of consumables", debit: "5000", credit: "5100" },
} as const satisfies Record<string, { sourceType: AccountingSourceType; name: string; debit: string; credit?: string }>;
export type MillPosting = keyof typeof MILL_POSTINGS;
const subtype = (kind: MillPosting) => `MILL_${kind}`;

const creditOf = (rule: (typeof MILL_POSTINGS)[MillPosting]) => ("credit" in rule ? rule.credit : "1200");

/** The mill's rules, made once per company: each debits its account and credits stock (1200), or the account it names. */
export async function ensureMillPostingRules(db: Db, companyId: string) {
  await ensureAccountingDefaults(companyId);
  const accounts = await db.chartOfAccount.findMany({ where: { companyId, code: { in: [...new Set(Object.values(MILL_POSTINGS).flatMap((rule) => [rule.debit, creditOf(rule)]))] } }, select: { id: true, code: true } });
  const account = (code: string) => accounts.find((row) => row.code === code)?.id ?? null;
  const existing = await db.postingRule.findMany({ where: { companyId, name: { in: Object.values(MILL_POSTINGS).map((rule) => rule.name) } }, select: { name: true } });
  for (const [kind, rule] of Object.entries(MILL_POSTINGS) as Array<[MillPosting, (typeof MILL_POSTINGS)[MillPosting]]>) {
    if (existing.some((row) => row.name === rule.name)) continue;
    await db.postingRule.create({
      data: {
        companyId,
        name: rule.name,
        sourceType: rule.sourceType,
        description: "Set up by the mill. Change the accounts here if the chart differs.",
        priority: 10,
        conditions: { create: [{ field: "EXPENSE_CATEGORY", operator: "EQ", valueString: subtype(kind) }] },
        lines: {
          create: [
            { accountId: account(rule.debit), direction: "DEBIT", basis: "AMOUNT", allocationValue: 100, sortOrder: 0 },
            { accountId: account(creditOf(rule)), direction: "CREDIT", basis: "AMOUNT", allocationValue: 100, sortOrder: 1 },
          ],
        },
      },
    });
  }
}

export type PostingOutcome = { posted: boolean; entryId?: string; error?: string };

async function post(
  db: Db,
  args: { companyId: string; userId: string; sourceType: AccountingSourceType; subtype?: string | null; sourceId: string; date: Date; description: string; amount: Prisma.Decimal },
): Promise<PostingOutcome> {
  const amount = args.amount.toDecimalPlaces(2);
  if (amount.lte(0)) return { posted: false };
  if (args.subtype) await ensureMillPostingRules(db, args.companyId);
  const result = await createJournalEntryFromSource(
    {
      companyId: args.companyId,
      sourceType: args.sourceType,
      sourceSubtype: args.subtype ?? null,
      sourceId: args.sourceId,
      entryDate: args.date,
      description: args.description,
      createdById: args.userId,
      amount,
      netAmount: amount,
      grossAmount: amount,
      taxAmount: 0,
    },
    undefined,
    { postNow: true },
  );
  return result.entryId ? { posted: true, entryId: result.entryId } : { posted: false, error: result.error ?? "Not posted" };
}

export const postMill = (db: Db, kind: MillPosting, args: { companyId: string; userId: string; sourceId: string; date: Date; description: string; amount: Prisma.Decimal }) =>
  post(db, { ...args, sourceType: MILL_POSTINGS[kind].sourceType, subtype: subtype(kind) });

/** A product's moving average cost at a site, or nothing when it has none. */
async function unitCostAt(db: Db, siteId: string, productId: string) {
  const line = await db.inventoryItem.findFirst({ where: { siteId, productId }, select: { unitCost: true } });
  return line?.unitCost ?? null;
}

export async function valueOf(db: Db, siteId: string, lines: Array<{ productId: string; quantity: Prisma.Decimal.Value }>) {
  let total = ZERO;
  for (const line of lines) {
    const cost = await unitCostAt(db, siteId, line.productId);
    if (cost) total = total.plus(D(line.quantity).times(cost));
  }
  return total;
}

/** The site a stock location belongs to. */
async function siteOf(db: Db, stockLocationId: string | null | undefined) {
  if (!stockLocationId) return null;
  return (await db.stockLocation.findUnique({ where: { id: stockLocationId }, select: { siteId: true } }))?.siteId ?? null;
}

/**
 * A production run: its inputs into work in progress and its bags out of it
 * at bag cost; an input treated as an operating expense is expensed.
 * Inputs treated as an asset stay on the balance sheet, as stock.
 */
export async function postProductionRun(db: Db, args: { companyId: string; userId: string; runId: string }) {
  const run = await db.millingProductionRun.findFirst({ where: { id: args.runId, companyId: args.companyId } });
  const site = await siteOf(db, run?.stockLocationId);
  if (!run || !site) return [];
  const issued = await db.millingLotMovement.findMany({ where: { companyId: args.companyId, sourceId: run.id, reason: "PRODUCTION_ISSUE" }, select: { quantity: true, lot: { select: { productId: true } } } });
  const byProduct = new Map<string, Prisma.Decimal>();
  for (const row of issued) byProduct.set(row.lot.productId, (byProduct.get(row.lot.productId) ?? ZERO).plus(row.quantity));
  const treatments = await treatmentsOf(db, args.companyId, [...byProduct.keys()]);
  const pick = (treatment: string) => [...byProduct].filter(([productId]) => treatments.get(productId) === treatment).map(([productId, quantity]) => ({ productId, quantity }));
  const into = run.bagCost ? run.bagCost.times(run.bags) : await valueOf(db, site, pick("COST_OF_SALES"));
  const expensed = await valueOf(db, site, pick("OPERATING_EXPENSE"));
  const base = { companyId: args.companyId, userId: args.userId, sourceId: run.id, date: run.producedOn };
  return [
    await post(db, { ...base, sourceType: "PRODUCTION_ISSUE", description: `Production run ${run.code}, batch ${run.batchNumber}: inputs`, amount: into }),
    await post(db, { ...base, sourceType: "PRODUCTION_OUTPUT", description: `Production run ${run.code}, batch ${run.batchNumber}: ${run.bags} bags`, amount: into }),
    await postMill(db, "RUN_EXPENSE", { ...base, description: `Production run ${run.code}: inputs expensed`, amount: expensed }),
  ];
}

/** Cost of the bags a delivery handed over. */
export async function postDeliveryCost(db: Db, args: { companyId: string; userId: string; deliveryId: string }): Promise<PostingOutcome> {
  const delivery = await db.millingTripDelivery.findFirst({ where: { id: args.deliveryId, companyId: args.companyId }, include: { lines: true } });
  if (!delivery?.completedAt) return { posted: false };
  const trip = await db.millingDelivery.findUnique({ where: { id: delivery.tripId }, select: { code: true, truckLocationId: true } });
  const site = await siteOf(db, trip?.truckLocationId);
  if (!trip || !site) return { posted: false };
  const amount = await valueOf(db, site, delivery.lines.map((line) => ({ productId: line.productId, quantity: line.deliveredBags ?? 0 })));
  return postMill(db, "COST_OF_SALES", { companyId: args.companyId, userId: args.userId, sourceId: delivery.id, date: delivery.completedAt, description: `Cost of bags delivered, trip ${trip.code}`, amount });
}

/** Cost of the bags in a sale: on the route or at the office. */
export async function postSaleCost(db: Db, args: { companyId: string; userId: string; saleId: string }): Promise<PostingOutcome> {
  const sale = await db.millingSale.findFirst({ where: { id: args.saleId, companyId: args.companyId }, include: { lines: true } });
  if (!sale || sale.status !== "SOLD") return { posted: false };
  const amount = await valueOf(db, sale.siteId, sale.lines.map((line) => ({ productId: line.productId, quantity: line.bags })));
  return postMill(db, "COST_OF_SALES", { companyId: args.companyId, userId: args.userId, sourceId: sale.id, date: sale.soldAt, description: `Cost of bags sold, ${sale.code}`, amount });
}

const batchCode = async (db: Db, lotId: string) => (await db.millingLot.findUnique({ where: { id: lotId }, select: { code: true } }))?.code ?? "";

/** Damaged bags counted back from a trip: written off at cost. */
export async function postTripDamage(db: Db, args: { companyId: string; userId: string; tripId: string }) {
  const trip = await db.millingDelivery.findFirst({ where: { id: args.tripId, companyId: args.companyId }, include: { lines: true } });
  const site = await siteOf(db, trip?.truckLocationId);
  if (!trip || !site) return [];
  const outcomes: PostingOutcome[] = [];
  for (const line of trip.lines.filter((row) => row.damagedBags > 0)) {
    const amount = await valueOf(db, site, [{ productId: line.productId, quantity: line.damagedBags }]);
    const description = `${line.damagedBags} damaged bags of batch ${await batchCode(db, line.lotId)}, trip ${trip.code}${line.damageReason ? `: ${line.damageReason}` : ""}`;
    outcomes.push(await postMill(db, "WRITE_OFF", { companyId: args.companyId, userId: args.userId, sourceId: `${line.id}:damaged`, date: trip.returnedAt ?? new Date(), description, amount }));
  }
  return outcomes;
}

/** Missing bags once settled: written off, or owed back by the driver or rep. */
export async function postMissingSettlement(db: Db, args: { companyId: string; userId: string; lineId: string }): Promise<PostingOutcome> {
  const line = await db.millingDeliveryLine.findFirst({ where: { id: args.lineId } });
  const trip = line ? await db.millingDelivery.findFirst({ where: { id: line.deliveryId, companyId: args.companyId }, select: { code: true, truckLocationId: true } }) : null;
  const site = await siteOf(db, trip?.truckLocationId);
  if (!line?.missingSettlement || !line.missingBags || !trip || !site) return { posted: false };
  const amount = await valueOf(db, site, [{ productId: line.productId, quantity: line.missingBags }]);
  const kind: MillPosting = line.missingSettlement === "WRITE_OFF" ? "WRITE_OFF" : "CHARGED";
  const who = line.missingSettlement === "CHARGE_DRIVER" ? ", charged to the driver" : line.missingSettlement === "CHARGE_REP" ? ", charged to the rep" : "";
  const description = `${line.missingBags} missing bags of batch ${await batchCode(db, line.lotId)}, trip ${trip.code}${who}`;
  return postMill(db, kind, { companyId: args.companyId, userId: args.userId, sourceId: `${line.id}:missing`, date: line.missingSettledAt ?? new Date(), description, amount });
}

/** Fuel issued to a machine, by the machine: a truck to fuel expense, the mill or generator to cost of sales. */
export async function postFuelIssue(db: Db, args: { companyId: string; userId: string; issueId: string; equipmentId: string; siteId: string; productId: string; litres: Prisma.Decimal.Value; at: Date; label: string }): Promise<PostingOutcome> {
  const equipment = await db.equipment.findFirst({ where: { id: args.equipmentId, site: { companyId: args.companyId } }, select: { kind: true, category: true } });
  if (!equipment) return { posted: false };
  const kind: MillPosting = fuelTreatment(equipment) === "OPERATING_EXPENSE" ? "FUEL_TRUCK" : "FUEL_PLANT";
  const amount = await valueOf(db, args.siteId, [{ productId: args.productId, quantity: args.litres }]);
  return postMill(db, kind, { companyId: args.companyId, userId: args.userId, sourceId: args.issueId, date: args.at, description: `Fuel to ${args.label}`, amount });
}
