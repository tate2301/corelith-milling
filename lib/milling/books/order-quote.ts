import { Prisma, type PrismaClient } from "@prisma/client";

import { resolveDefaultTaxTemplate } from "@/lib/accounting/tax-rules";
import { frozenFields } from "@/lib/books/core/currency";
import { nextNumber } from "@/lib/books/core/numbering";

import { writeMillAuditEvent } from "../audit/write";
import { millRefusal } from "../errors";

/**
 * A quotation for a logged order (Grandmeal spec, Stage 2): marketing finds a
 * buyer and logs what they want, and the system prices it from the system's
 * prices and makes the quotation to send to them, as a PDF.
 *
 * - Each bag is priced at the product's price, or at the price already on the
 *   order line. That price is kept on the line, so the invoice that follows
 *   delivery charges what the buyer was quoted, even if the price list moves.
 * - A bag's price includes tax (as the mill's invoices price it): the
 *   quotation shows each line before tax and its tax, adding up to bags times
 *   the price.
 * - The quotation is core's own (`SalesQuotation`), so it numbers from
 *   Books' series, shows in Books › Quotes and renders through core's PDF.
 *   It is valid for 14 days. Confirming the order marks it accepted;
 *   cancelling the order voids it.
 */

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
const VALID_DAYS = 14;
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

export interface OrderQuote {
  id: string;
  number: string;
  total: number;
  validUntil: string | null;
  /** The PDF, to download and send. */
  pdf: string;
}

const pdfOf = (orderId: string) => `/api/milling/customer-orders/${orderId}/quote?download=1`;

async function quoteOf(db: Db | Tx, companyId: string, quotationId: string, orderId: string): Promise<OrderQuote | null> {
  const quote = await db.salesQuotation.findFirst({ where: { id: quotationId, companyId }, select: { id: true, quotationNumber: true, total: true, validUntil: true } });
  return quote ? { id: quote.id, number: quote.quotationNumber, total: round(quote.total, 2), validUntil: quote.validUntil ? quote.validUntil.toISOString().slice(0, 10) : null, pdf: pdfOf(orderId) } : null;
}

/** The order's quotation, made now if it has none: priced from the system's prices. Once per order. */
export async function quoteOrder(db: Db, args: { companyId: string; userId: string; orderId: string }): Promise<OrderQuote> {
  return db.$transaction(async (tx) => {
    // The order's row is held, so two requests make one quotation.
    await tx.$queryRaw`SELECT "id" FROM "MillingCustomerOrder" WHERE "id" = ${args.orderId} FOR UPDATE`;
    const order = await tx.millingCustomerOrder.findFirst({ where: { id: args.orderId, companyId: args.companyId }, include: { lines: true } });
    if (!order) throw millRefusal("That order is not in this workspace.");
    if (order.quotationId) {
      const existing = await quoteOf(tx, args.companyId, order.quotationId, order.id);
      if (existing) return existing;
    }
    if (order.status === "CANCELLED") throw millRefusal(`${order.code} is cancelled; it has no quotation.`);

    const products = await tx.product.findMany({ where: { companyId: args.companyId, id: { in: order.lines.map((line) => line.productId) } }, select: { id: true, name: true, standardPrice: true, netWeightKg: true } });
    const priced = order.lines.map((line) => {
      const product = products.find((entry) => entry.id === line.productId)!;
      const price = line.unitPrice ?? product.standardPrice;
      return { line, product, price: D(price) };
    });
    const unpriced = priced.filter((row) => row.price.lte(0));
    if (unpriced.length) throw millRefusal(`Set a price on ${unpriced.map((row) => row.product.name).join(", ")} before it can be quoted.`);

    const date = new Date();
    const template = await resolveDefaultTaxTemplate({ companyId: args.companyId, appliesTo: "SALES", partyType: "CUSTOMER", partyId: order.customerId, documentDate: date, currency: "USD" });
    const taxCode = template.defaultTaxCodeId ? await tx.taxCode.findFirst({ where: { id: template.defaultTaxCodeId, companyId: args.companyId }, select: { id: true, rate: true } }) : null;
    const rate = Number(taxCode?.rate ?? 0);
    const factor = 1 + rate / 100;

    const lines = priced.map(({ line, product, price }) => {
      const lineTotal = round(price.times(line.bags).toNumber(), 2);
      const unitPrice = round(price.toNumber() / factor, 4);
      const net = round(unitPrice * line.bags, 2);
      return {
        description: `${product.name}, per bag${product.netWeightKg ? ` (${Number(product.netWeightKg)} kg)` : ""}`,
        quantity: line.bags,
        unitPrice,
        taxCodeId: taxCode?.id,
        taxRate: rate,
        taxAmount: round(lineTotal - net, 2),
        lineTotal,
      };
    });
    const total = round(lines.reduce((sum, line) => sum + line.lineTotal, 0), 2);
    const taxTotal = round(lines.reduce((sum, line) => sum + line.taxAmount, 0), 2);
    const validUntil = new Date(date.getTime() + VALID_DAYS * 86_400_000);

    const quotation = await tx.salesQuotation.create({
      data: {
        ...(await frozenFields(args.companyId, "USD", date, total)),
        companyId: args.companyId,
        customerId: order.customerId,
        quotationNumber: await nextNumber(tx, args.companyId, "quotation"),
        quotationDate: date,
        validUntil,
        status: "SENT",
        currency: "USD",
        subTotal: round(total - taxTotal, 2),
        taxTotal,
        total,
        notes: `Quotation for order ${order.code}. Prices are per bag in US dollars${rate ? `, tax included at ${rate}%` : ""}. Valid for ${VALID_DAYS} days.`,
        createdById: args.userId,
        issuedById: args.userId,
        issuedAt: date,
        lines: { create: lines },
      },
      select: { id: true, quotationNumber: true },
    });
    // The price the buyer was quoted stays on the order, so delivery invoices at it.
    for (const { line, price } of priced) {
      if (line.unitPrice === null) await tx.millingCustomerOrderLine.update({ where: { id: line.id }, data: { unitPrice: price } });
    }
    await tx.millingCustomerOrder.update({ where: { id: order.id }, data: { quotationId: quotation.id } });
    await writeMillAuditEvent(
      { companyId: args.companyId, actorId: args.userId, eventType: "milling.customer-order.quoted", entityType: "MillingCustomerOrder", entityId: order.id, payload: { code: order.code, quotation: quotation.quotationNumber, total } },
      tx,
    );
    return { id: quotation.id, number: quotation.quotationNumber, total, validUntil: validUntil.toISOString().slice(0, 10), pdf: pdfOf(order.id) };
  });
}

/** What happens to the quotation when its order moves: confirmed is accepted, cancelled is void. */
export async function settleOrderQuote(db: Db | Tx, args: { companyId: string; quotationId: string | null; to: "ACCEPTED" | "VOIDED" }) {
  if (!args.quotationId) return;
  await db.salesQuotation.updateMany({ where: { id: args.quotationId, companyId: args.companyId, status: { in: ["DRAFT", "SENT"] } }, data: { status: args.to } });
}
