import { Prisma, type PrismaClient } from "@prisma/client";

import { resolveDefaultTaxTemplate } from "@/lib/accounting/tax-rules";
import { writePlatformAuditEvent } from "@/lib/audit/platform";
import { canDo, type BooksActor } from "@/lib/books/core/can-do";
import { ReceiptRefused } from "@/lib/books/core/receipt-facts";
import { createSalesInvoice, InvoiceRefused } from "@/lib/books/create-invoice";
import { DraftInvoiceRefused, issueDraftInvoice } from "@/lib/books/issue-invoice";
import { recordBooksPayment } from "@/lib/books/payment-create";

import { millRefusal } from "../errors";
import { exTax } from "./sellers";
import { postDeliveryCost, postSaleCost } from "./stock-postings";

/**
 * Trips in Books (Grandmeal spec, What each event posts):
 *
 * - A delivery marked Complete, or a route sale, is sold at once: a sales
 *   invoice to the customer for the bags handed over, each line's voucher as
 *   that line's discount, so Books shows gross sales and discounts given apart.
 *   (Sales and receivable up; cost of sales up, finished goods down.)
 * - Each sale's bags post to cost of sales at their moving average cost
 *   (stock-postings.ts), with the sale and once.
 * - When accounting confirms a payment reached the bank, EcoCash or the cash
 *   banked, it is a receipt against that invoice. (Bank up; receivable down.)
 *
 * Nobody re-keys a sale. A sale whose posting failed (a tax rule, a missing
 * account) waits on accounting's Awaiting close list with the reason, and is
 * posted from there.
 */

type Db = PrismaClient;
const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
const day = (at: Date) => at.toISOString().slice(0, 10);
const WALK_IN = "Walk-in, route sale";

async function walkIn(db: Db, companyId: string) {
  const existing = await db.customer.findFirst({ where: { companyId, name: WALK_IN }, select: { id: true } });
  return existing ?? db.customer.create({ data: { companyId, name: WALK_IN }, select: { id: true } });
}

async function invoiceFor(
  db: Db,
  args: { companyId: string; userId: string; customerId: string; date: Date; reference: string; lines: Array<{ productId: string; bags: number; unitPrice: Prisma.Decimal; amount: Prisma.Decimal }> },
) {
  const lines = args.lines.filter((line) => line.bags > 0);
  if (!lines.length) return null;
  const products = await db.product.findMany({ where: { id: { in: lines.map((line) => line.productId) } }, select: { id: true, name: true } });
  const template = await resolveDefaultTaxTemplate({ companyId: args.companyId, appliesTo: "SALES", partyType: "CUSTOMER", partyId: args.customerId, documentDate: args.date, currency: "USD" });
  const taxCode = template.defaultTaxCodeId ? await db.taxCode.findFirst({ where: { id: template.defaultTaxCodeId, companyId: args.companyId }, select: { id: true, rate: true } }) : null;
  const rate = Number(taxCode?.rate ?? 0);
  const draft = await createSalesInvoice(
    { companyId: args.companyId, userId: args.userId },
    {
      customerId: args.customerId,
      invoiceDate: day(args.date),
      notes: args.reference,
      issueNow: false,
      lines: lines.map((line) => ({
        productId: line.productId,
        description: `${products.find((product) => product.id === line.productId)?.name ?? "Bags"}, ${args.reference}`,
        quantity: line.bags,
        ...exTax(line.unitPrice, line.bags, line.amount, rate),
        taxCodeId: taxCode?.id,
      })),
    },
  );
  await issueDraftInvoice({ companyId: args.companyId, userId: args.userId }, draft.id);
  return draft.id;
}

function refusalOf(error: unknown): never {
  if (error instanceof InvoiceRefused || error instanceof DraftInvoiceRefused || error instanceof ReceiptRefused) throw millRefusal(error.message);
  throw error;
}

/** Sell a completed delivery in Books, once: an invoice for the bags handed over. */
export async function postTripDelivery(db: Db, args: { companyId: string; userId: string; deliveryId: string }) {
  const delivery = await db.millingTripDelivery.findFirst({ where: { id: args.deliveryId, companyId: args.companyId }, include: { lines: true, trip: { select: { code: true } } } });
  if (!delivery) throw millRefusal("That delivery is not in this workspace.");
  if (delivery.status === "ASSIGNED" || delivery.status === "CANCELLED") return delivery.invoiceId;
  // Cost of sales goes with the sale; it posts once, so asking again is safe.
  await postDeliveryCost(db, { companyId: args.companyId, userId: args.userId, deliveryId: delivery.id });
  if (delivery.invoiceId) return delivery.invoiceId;
  try {
    const invoiceId = await invoiceFor(db, {
      companyId: args.companyId,
      userId: args.userId,
      customerId: delivery.customerId,
      date: delivery.completedAt ?? new Date(),
      reference: `Trip ${delivery.trip.code}`,
      lines: delivery.lines.map((line) => {
        const bags = line.deliveredBags ?? 0;
        const share = line.bags ? line.discount.times(bags).dividedBy(line.bags).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) : D(0);
        return { productId: line.productId, bags, unitPrice: line.unitPrice, amount: line.unitPrice.times(bags).minus(share) };
      }),
    });
    if (invoiceId) {
      await db.millingTripDelivery.update({ where: { id: delivery.id }, data: { invoiceId } });
      await writePlatformAuditEvent({ companyId: args.companyId, actorId: args.userId, eventType: "milling.trip-delivery.posted", entityType: "MillingTripDelivery", entityId: delivery.id, payload: { invoiceId } });
    }
    return invoiceId;
  } catch (error) {
    refusalOf(error);
  }
}

/** Sell a route sale in Books, once: to its customer, or the walk-in customer. */
export async function postRouteSale(db: Db, args: { companyId: string; userId: string; saleId: string }) {
  const sale = await db.millingSale.findFirst({ where: { id: args.saleId, companyId: args.companyId, source: "ROUTE" }, include: { lines: true } });
  if (!sale) throw millRefusal("That sale is not in this workspace.");
  if (sale.status !== "SOLD") return sale.invoiceId;
  await postSaleCost(db, { companyId: args.companyId, userId: args.userId, saleId: sale.id });
  if (sale.invoiceId) return sale.invoiceId;
  try {
    const customerId = sale.customerId ?? (await walkIn(db, args.companyId)).id;
    const invoiceId = await invoiceFor(db, { companyId: args.companyId, userId: args.userId, customerId, date: sale.soldAt, reference: `Route sale ${sale.code}`, lines: sale.lines.map((line) => ({ productId: line.productId, bags: line.bags, unitPrice: line.unitPrice, amount: line.amount })) });
    if (invoiceId) await db.millingSale.update({ where: { id: sale.id }, data: { invoiceId, postedAt: new Date() } });
    return invoiceId;
  } catch (error) {
    refusalOf(error);
  }
}

/** What is still open on an invoice: its total less what was paid, credited or written off. */
export async function openOn(db: Db, invoiceId: string) {
  const invoice = await db.salesInvoice.findUnique({ where: { id: invoiceId }, select: { total: true, amountPaid: true, creditTotal: true, writeOffTotal: true } });
  if (!invoice) return 0;
  return Math.round((invoice.total - invoice.amountPaid - invoice.creditTotal - invoice.writeOffTotal) * 100) / 100;
}

/** Accounting confirms money reached a money account: a receipt against the sale's invoice. */
export async function confirmPayment(db: Db, actor: BooksActor, args: { invoiceId: string; customerId: string; amount: number; bankAccountId: string; reference: string; receivedAt?: Date }) {
  const check = canDo(actor, "pay");
  if (!check.allowed) throw millRefusal(check.reason);
  if (!(args.amount > 0)) throw millRefusal("Enter the amount that reached the account.");
  const open = await openOn(db, args.invoiceId);
  if (args.amount - open > 0.005) throw millRefusal(`Only $${open.toFixed(2)} is open on it.`);
  const account = await db.bankAccount.findFirst({ where: { id: args.bankAccountId, companyId: actor.companyId, isActive: true }, select: { currency: true } });
  if (!account) throw millRefusal("Choose the money account the money reached.");
  try {
    const result = await recordBooksPayment(actor, {
      customerId: args.customerId,
      bankAccountId: args.bankAccountId,
      receivedAt: day(args.receivedAt ?? new Date()),
      currency: account.currency,
      amount: args.amount,
      reference: args.reference,
      allocations: [{ invoiceId: args.invoiceId, amount: args.amount }],
    });
    return result.receipts.map((row) => row.number).join(", ");
  } catch (error) {
    refusalOf(error);
  }
}
