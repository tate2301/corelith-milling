import { z } from "zod";

import { millRoute, readBody } from "@/lib/milling/api";
import { actOnOrders, orderActor } from "@/lib/milling/distribution/order-many";
import { prisma } from "@/lib/prisma";

const body = z.object({
  ids: z.array(z.string().uuid()).min(1, "Tick at least one.").max(50),
  salesRepId: z.string().uuid("Choose the sales rep."),
  driverId: z.string().uuid().nullable().optional(),
});

/** The accountant or a manager assigns the ticked orders to a sales rep and, if wanted, a driver. */
export const POST = millRoute("order.assign", async (context, request) => actOnOrders(prisma, { actor: orderActor(context), action: "assign", ...(await readBody(request, body)) }));

async function membersOf(companyId: string, groupCode: string) {
  const members = await prisma.millingGroupMember.findMany({ where: { companyId, groupCode }, select: { userId: true } });
  return prisma.user.findMany({ where: { companyId, isActive: true, id: { in: members.map((row) => row.userId) } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
}

/** Who an order can be assigned to: the Sales rep group, and the Driver group for the optional driver. */
export const GET = millRoute("order.assign", async ({ companyId }) => ({ rows: await membersOf(companyId, "SALES_REP"), drivers: await membersOf(companyId, "DRIVER") }));
