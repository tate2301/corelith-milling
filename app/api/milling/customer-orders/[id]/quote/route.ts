import { NextResponse } from "next/server";

import { renderMoneyPdfResponse } from "@/lib/books/pdf-response";
import { millRefusal, millRoute } from "@/lib/milling/api";
import { quoteOrder } from "@/lib/milling/books/order-quote";
import { orderScope } from "@/lib/milling/distribution/customer-orders";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * The order's quotation as a PDF, to download and send to the buyer (`?download=1`
 * saves it). Whoever may see the order may have it: marketing its own, the rep
 * theirs, the accountant and managers all. An order logged before quotations
 * is quoted now, from the system's prices.
 */
export const GET = millRoute<{ id: string }>(null, async (context, request, { id }) => {
  const order = await prisma.millingCustomerOrder.findFirst({ where: { id, companyId: context.companyId, ...orderScope(orderActor(context)) }, select: { id: true } });
  if (!order) throw millRefusal("That order is not one of yours.");
  const quote = await quoteOrder(prisma, { companyId: context.companyId, userId: context.userId, orderId: id });
  const response = await renderMoneyPdfResponse(request, context.companyId, quote.id, "QUOTATION");
  return new NextResponse(response.body, { status: response.status, headers: response.headers });
});
