import { z } from "zod";

import { millRoute, readBody } from "@/lib/milling/api";
import { DISPOSITIONS, returnAfterSale, returnable } from "@/lib/milling/books/returns";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { prisma } from "@/lib/prisma";

/** What can still come back on a delivery or sale, and the stores bags come back into. */
export const GET = millRoute<{ id: string }>("order.close", async ({ companyId }, _request, { id }) => {
  const [source, stores] = await Promise.all([
    returnable(prisma, companyId, id),
    prisma.stockLocation.findMany({ where: { site: { companyId }, isActive: true }, select: { id: true, code: true, name: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  return { ...source, stores };
});

const body = z.object({
  reason: z.string().trim().min(3, "Say why the bags came back.").max(500),
  stockLocationId: z.string().uuid().nullable().optional(),
  lines: z.array(z.object({ productId: z.string().uuid(), bags: z.coerce.number().int().min(0), disposition: z.enum(DISPOSITIONS) })).min(1),
});

/** Accounting takes bags back after a sale: a credit note in Books, the bags on hold or written off. */
export const POST = millRoute<{ id: string }>("order.close", async (context, request, { id }) => {
  const input = await readBody(request, body);
  const source = await returnable(prisma, context.companyId, id);
  return returnAfterSale(prisma, { actor: orderActor(context), sourceType: source.sourceType, sourceId: id, ...input });
});
