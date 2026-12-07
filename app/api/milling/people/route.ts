import { z } from "zod";

import { MILL_GROUPS } from "@/lib/milling/access/groups";
import { createMillPerson } from "@/lib/milling/access/people";
import { millRoute, readBody } from "@/lib/milling/api";
import { prisma } from "@/lib/prisma";

const body = z.object({
  name: z.string().trim().max(120).default(""),
  employeeId: z.string().uuid().nullish(),
  email: z.string().trim().min(3, "Enter their email.").max(320),
  password: z.string().min(8, "The temporary password is at least 8 characters.").max(200),
  groups: z.array(z.string()).min(1, "Tick at least one group.").max(MILL_GROUPS.length),
});

/** Employees and sign-in users, for crews, supervisors, drivers and sellers. */
export const GET = millRoute(null, async ({ companyId }) => {
  const [employees, users] = await Promise.all([
    prisma.employee.findMany({ where: { companyId, isActive: true }, select: { id: true, name: true, employeeId: true, jobTitle: true, userId: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { companyId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { employees: employees.map(({ userId, ...employee }) => ({ ...employee, hasLogin: userId !== null })), users };
});

/** The owner adds a person from Who does what: their account and mill groups together. */
export const POST = millRoute("settings.manage", async ({ companyId, session }, request) => {
  const input = await readBody(request, body);
  const user = session.user as { id: string; role: string; workspaceProfile?: string | null; enabledFeatures?: string[] };
  return createMillPerson(prisma, {
    companyId,
    actor: { id: user.id, role: user.role },
    workspace: { workspaceProfile: user.workspaceProfile, enabledFeatures: user.enabledFeatures },
    ...input,
  });
});
