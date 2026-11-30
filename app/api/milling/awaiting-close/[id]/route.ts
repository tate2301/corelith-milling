import { z } from "zod";

import { millRefusal, millRoute, readBody } from "@/lib/milling/api";
import { awaitingClose } from "@/lib/milling/distribution/awaiting-close";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { closeTripDelivery, confirmRouteSale } from "@/lib/milling/distribution/trip-close";
import { prisma } from "@/lib/prisma";

/** One row of Awaiting close. */
export const GET = millRoute<{ id: string }>("money.view", async ({ companyId }, _request, { id }) => {
  const row = (await awaitingClose(prisma, companyId)).find((entry) => entry.id === id);
  if (!row) throw millRefusal("That is not waiting to close.");
  return row;
});

const body = z.object({ kind: z.enum(["delivery", "sale"]), amount: z.coerce.number().positive().nullable().optional(), bankAccountId: z.string().uuid().nullable().optional() });

/** Accounting confirms what reached the account; a delivery paid in full closes. */
export const POST = millRoute<{ id: string }>("order.close", async (context, request, { id }) => {
  const input = await readBody(request, body);
  const actor = orderActor(context);
  if (input.kind === "delivery") return closeTripDelivery(prisma, { actor, deliveryId: id, amount: input.amount ?? null, bankAccountId: input.bankAccountId ?? null });
  if (!input.amount || !input.bankAccountId) throw millRefusal("Enter the amount and the account it reached.");
  return confirmRouteSale(prisma, { actor, saleId: id, amount: input.amount, bankAccountId: input.bankAccountId });
});
