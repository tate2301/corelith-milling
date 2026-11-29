import { isRefusal, millRefusal, millRoute, readBody } from "@/lib/milling/api";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { approveGateIn, approveGateOut } from "@/lib/milling/distribution/trips-flow";
import { idsBody } from "@/lib/milling/reports/approve-ids";
import { prisma } from "@/lib/prisma";

/** Security approves the ticked trucks at the gate: out when loaded and read out, back in when read in. */
export const POST = millRoute("gate.approve", async (context, request) => {
  const actor = orderActor(context);
  const { ids } = await readBody(request, idsBody);
  const results: Array<{ id: string; ok: boolean; message: string }> = [];
  for (const tripId of ids) {
    try {
      const trip = await prisma.millingDelivery.findFirst({ where: { id: tripId, companyId: actor.companyId }, select: { status: true } });
      const done = trip?.status === "OUT" ? await approveGateIn(prisma, { actor, tripId }) : await approveGateOut(prisma, { actor, tripId });
      results.push({ id: tripId, ok: true, message: done.code });
    } catch (error) {
      if (!isRefusal(error)) throw error;
      results.push({ id: tripId, ok: false, message: error.message });
    }
  }
  if (!results.some((row) => row.ok)) throw millRefusal(results.map((row) => row.message).join(" "));
  return { results };
});
