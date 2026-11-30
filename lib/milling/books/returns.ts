import { Prisma, type PrismaClient } from "@prisma/client";

import { createSalesCreditNote, CreditNoteRefused } from "@/lib/accounting/credit-notes";
import { writePlatformAuditEvent } from "@/lib/audit/platform";

import { can, millAccessFor } from "../access/groups";
import type { OrderActor } from "../distribution/customer-orders";
import { millRefusal } from "../errors";
import { nextDailyCode } from "../records/codes";
import { createLot, receiveIntoLot } from "../stock/ledger";
import { postMill, valueOf } from "./stock-postings";

/**
 * Bags given back after a sale (Grandmeal spec, What each event posts):
 * accounting raises a credit note in Books against the sale's invoice, at the
 * price each bag was billed (after its voucher, with its tax). Each line's bags
 * either come back into a store, as a lot of their own on hold until QC
 * releases them, or are written off. Their cost comes off cost of sales:
 * into stock, or to write-offs.
 *
 * Sales returns up, receivable down, cost of sales reversed. No more bags of
 * a product come back than were sold, less what came back before.
 */

type Db = PrismaClient;
const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
export const RETURN_ENTITY = "MillingSaleReturn";
export const DISPOSITIONS = ["BACK", "WRITE_OFF"] as const;
export type Disposition = (typeof DISPOSITIONS)[number];

type Sold = { code: string; invoiceId: string; customer: string; lines: Array<{ productId: string; bags: number }> };

async function soldOn(db: Db, companyId: string, sourceType: "DELIVERY" | "SALE", sourceId: string): Promise<Sold> {
  if (sourceType === "DELIVERY") {
    const delivery = await db.millingTripDelivery.findFirst({ where: { id: sourceId, companyId }, include: { lines: true } });
    if (!delivery) throw millRefusal("That delivery is not in this workspace.");
    if (!delivery.invoiceId) throw millRefusal("That delivery is not in Books yet. Post it from Awaiting close first.");
    const order = await db.millingCustomerOrder.findUnique({ where: { id: delivery.orderId }, select: { code: true } });
    const customer = await db.customer.findUnique({ where: { id: delivery.customerId }, select: { name: true } });
    return { code: order?.code ?? "the delivery", invoiceId: delivery.invoiceId, customer: customer?.name ?? "", lines: delivery.lines.map((line) => ({ productId: line.productId, bags: line.deliveredBags ?? 0 })) };
  }
  const sale = await db.millingSale.findFirst({ where: { id: sourceId, companyId }, include: { lines: true } });
  if (!sale) throw millRefusal("That sale is not in this workspace.");
  if (sale.status !== "SOLD") throw millRefusal(`${sale.code} is voided.`);
  if (!sale.invoiceId) throw millRefusal(`${sale.code} is not in Books yet. Post it first.`);
  const customer = sale.customerId ? await db.customer.findUnique({ where: { id: sale.customerId }, select: { name: true } }) : null;
  return { code: sale.code, invoiceId: sale.invoiceId, customer: customer?.name ?? "", lines: sale.lines.map((line) => ({ productId: line.productId, bags: line.bags })) };
}

/**
 * What each product's bag was billed at on the invoice, with its tax: the
 * line totals over the bags, so vouchers and rounding are as billed. The
 * credit takes tax out at full precision, as the invoice did, so it credits
 * exactly what was charged.
 */
async function billedAt(db: Db, invoiceId: string) {
  const lines = await db.salesInvoiceLine.findMany({ where: { invoiceId }, select: { productId: true, quantity: true, lineTotal: true, taxCodeId: true, taxRate: true } });
  const byProduct = new Map<string, { gross: number; quantity: number; taxCodeId: string | null; taxRate: number }>();
  for (const line of lines) {
    if (!line.productId) continue;
    const row = byProduct.get(line.productId) ?? { gross: 0, quantity: 0, taxCodeId: line.taxCodeId, taxRate: line.taxRate };
    row.gross += line.lineTotal;
    row.quantity += line.quantity;
    byProduct.set(line.productId, row);
  }
  return new Map(
    [...byProduct].map(([productId, row]) => {
      const gross = row.quantity > 0 ? row.gross / row.quantity : 0;
      const net = gross / (1 + row.taxRate / 100);
      return [productId, { net, unitPrice: D(net).toDecimalPlaces(4), taxCodeId: row.taxCodeId, taxRate: row.taxRate }];
    }),
  );
}

/** Bags of each product already given back against this sale. */
async function returnedBefore(db: Db, companyId: string, sourceType: string, sourceId: string) {
  const lines = await db.millingSaleReturnLine.findMany({ where: { saleReturn: { companyId, sourceType, sourceId } }, select: { productId: true, bags: true } });
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.productId, (totals.get(line.productId) ?? 0) + line.bags);
  return totals;
}

export async function returnAfterSale(
  db: Db,
  args: {
    actor: OrderActor;
    sourceType: "DELIVERY" | "SALE";
    sourceId: string;
    reason: string;
    /** The store bags coming back go into, on hold for QC. */
    stockLocationId?: string | null;
    lines: Array<{ productId: string; bags: number; disposition: Disposition }>;
  },
) {
  const { actor } = args;
  if (!can(millAccessFor(actor.role, actor.groups), "order.close")) throw millRefusal("Only accounting raises credit notes.");
  if (args.reason.trim().length < 3) throw millRefusal("Say why the bags came back.");
  const lines = args.lines.filter((line) => line.bags !== 0);
  if (!lines.length) throw millRefusal("Enter the bags given back.");
  for (const line of lines) {
    if (!Number.isInteger(line.bags) || line.bags < 0) throw millRefusal("Bags given back are whole numbers above nothing.");
    if (!DISPOSITIONS.includes(line.disposition)) throw millRefusal("Say whether the bags come back into stock or are written off.");
  }
  const sold = await soldOn(db, actor.companyId, args.sourceType, args.sourceId);
  const before = await returnedBefore(db, actor.companyId, args.sourceType, args.sourceId);
  const products = await db.product.findMany({ where: { id: { in: lines.map((line) => line.productId) }, companyId: actor.companyId }, select: { id: true, name: true } });
  const name = (id: string) => products.find((product) => product.id === id)?.name ?? "That product";
  for (const productId of new Set(lines.map((line) => line.productId))) {
    const asked = lines.filter((line) => line.productId === productId).reduce((sum, line) => sum + line.bags, 0);
    const left = sold.lines.filter((line) => line.productId === productId).reduce((sum, line) => sum + line.bags, 0) - (before.get(productId) ?? 0);
    if (asked > left) throw millRefusal(left > 0 ? `Only ${left} bags of ${name(productId)} on ${sold.code} can still come back.` : `No bags of ${name(productId)} on ${sold.code} can come back.`);
  }
  const store = lines.some((line) => line.disposition === "BACK")
    ? await db.stockLocation.findFirst({ where: { id: args.stockLocationId ?? "", site: { companyId: actor.companyId }, isActive: true }, select: { id: true, siteId: true } })
    : null;
  if (lines.some((line) => line.disposition === "BACK") && !store) throw millRefusal("Choose the store the bags come back into.");
  const prices = await billedAt(db, sold.invoiceId);
  if (lines.some((line) => !prices.has(line.productId))) throw millRefusal(`${name(lines.find((line) => !prices.has(line.productId))!.productId)} is not on ${sold.code}'s invoice.`);

  const saved = await db.$transaction(async (tx) => {
    const code = await nextDailyCode(tx, "millingSaleReturn", actor.companyId, "RT");
    const created = await tx.millingSaleReturn.create({
      data: { companyId: actor.companyId, code, sourceType: args.sourceType, sourceId: args.sourceId, invoiceId: sold.invoiceId, reason: args.reason.trim(), createdById: actor.userId },
    });
    for (const [index, line] of lines.entries()) {
      let lotId: string | null = null;
      if (line.disposition === "BACK") {
        // A lot of their own, on hold: bags that left the mill are released by QC before they sell again.
        const unitCost = await tx.inventoryItem.findFirst({ where: { siteId: store!.siteId, productId: line.productId }, select: { unitCost: true } });
        const lot = await createLot(tx, { companyId: actor.companyId, code: `${code}-${index + 1}`, productId: line.productId, status: "HOLD", originType: "RETURN", originId: created.id, attributes: { from: sold.code, customer: sold.customer } });
        await receiveIntoLot(tx, { companyId: actor.companyId, userId: actor.userId, sourceType: RETURN_ENTITY, sourceId: created.id, reference: `${code} · ${sold.code}`, lotId: lot.id, stockLocationId: store!.id, quantity: line.bags, reason: "DELIVERY_RETURN", unitCost: unitCost?.unitCost ?? undefined });
        lotId = lot.id;
      }
      await tx.millingSaleReturnLine.create({ data: { returnId: created.id, productId: line.productId, bags: line.bags, unitPrice: prices.get(line.productId)!.unitPrice, disposition: line.disposition, lotId } });
    }
    await writePlatformAuditEvent(
      { companyId: actor.companyId, actorId: actor.userId, eventType: "milling.sale-return.raised", entityType: RETURN_ENTITY, entityId: created.id, payload: { code, from: sold.code, lines: lines.map((line) => ({ product: name(line.productId), bags: line.bags, disposition: line.disposition })) } },
      tx,
    );
    return created;
  });

  // Books after the stock: the credit note, then the cost.
  try {
    const note = await createSalesCreditNote(
      { companyId: actor.companyId, userId: actor.userId },
      {
        invoiceId: sold.invoiceId,
        noteDate: new Date().toISOString().slice(0, 10),
        reason: `${saved.code}: ${args.reason.trim()}`,
        issueNow: true,
        lines: lines.map((line) => {
          const price = prices.get(line.productId)!;
          return { description: `${name(line.productId)} given back, ${sold.code}`, quantity: line.bags, unitPrice: price.net, taxCodeId: price.taxCodeId ?? undefined, taxRate: price.taxRate };
        }),
      },
    );
    await db.millingSaleReturn.update({ where: { id: saved.id }, data: { creditNoteId: note.id } });
  } catch (error) {
    if (error instanceof CreditNoteRefused) throw millRefusal(`${saved.code} is recorded, but Books refused the credit note: ${error.message}`);
    throw error;
  }
  await postReturnCost(db, { companyId: actor.companyId, userId: actor.userId, returnId: saved.id });
  return db.millingSaleReturn.findUniqueOrThrow({ where: { id: saved.id }, include: { lines: true } });
}

/** A return's cost off cost of sales: bags back into stock, the rest to write-offs. Once per return and kind. */
export async function postReturnCost(db: Db, args: { companyId: string; userId: string; returnId: string }) {
  const saved = await db.millingSaleReturn.findFirst({ where: { id: args.returnId, companyId: args.companyId }, include: { lines: true } });
  if (!saved) return [];
  const site = await db.site.findFirst({ where: { companyId: args.companyId }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!site) return [];
  const value = (disposition: Disposition) => valueOf(db, site.id, saved.lines.filter((line) => line.disposition === disposition).map((line) => ({ productId: line.productId, quantity: line.bags })));
  const base = { companyId: args.companyId, userId: args.userId, date: saved.createdAt };
  return [
    await postMill(db, "RETURN_BACK", { ...base, sourceId: `${saved.id}:back`, description: `Bags back after a sale, ${saved.code}`, amount: await value("BACK") }),
    await postMill(db, "RETURN_WRITE_OFF", { ...base, sourceId: `${saved.id}:written-off`, description: `Bags given back and written off, ${saved.code}`, amount: await value("WRITE_OFF") }),
  ];
}

/** What can still come back on a delivery or a sale, by its id: each product's bags sold, less any given back. */
export async function returnable(db: Db, companyId: string, sourceId: string) {
  const sourceType: "DELIVERY" | "SALE" = (await db.millingTripDelivery.findFirst({ where: { id: sourceId, companyId }, select: { id: true } })) ? "DELIVERY" : "SALE";
  const sold = await soldOn(db, companyId, sourceType, sourceId);
  const before = await returnedBefore(db, companyId, sourceType, sourceId);
  const products = await db.product.findMany({ where: { id: { in: sold.lines.map((line) => line.productId) } }, select: { id: true, name: true } });
  const totals = new Map<string, number>();
  for (const line of sold.lines) totals.set(line.productId, (totals.get(line.productId) ?? 0) + line.bags);
  return {
    sourceType,
    code: sold.code,
    customer: sold.customer,
    products: [...totals].map(([productId, bags]) => ({ id: productId, name: products.find((product) => product.id === productId)?.name ?? "", sold: bags, left: bags - (before.get(productId) ?? 0) })).filter((row) => row.left > 0),
  };
}
