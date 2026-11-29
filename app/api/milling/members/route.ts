import { millRoute } from "@/lib/milling/api";
import { isMillGroupCode } from "@/lib/milling/access/groups";
import { millRefusal } from "@/lib/milling/errors";
import { prisma } from "@/lib/prisma";

/** Everyone active in a mill group, by name: `?group=DRIVER`. For choosing a trip's driver or rep. */
export const GET = millRoute(null, async ({ companyId }, request) => {
  const group = new URL(request.url).searchParams.get("group") ?? "";
  if (!isMillGroupCode(group)) throw millRefusal("No such group.");
  const members = await prisma.millingGroupMember.findMany({ where: { companyId, groupCode: group }, select: { userId: true } });
  const rows = await prisma.user.findMany({ where: { companyId, isActive: true, id: { in: members.map((row) => row.userId) } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return { rows };
});
