import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";

import { ROLE_ROUTE_ALLOWLIST } from "@/lib/auth-core/role-routes";
import { repriceCompany } from "@/lib/platform/entitlements";
import { clearUserFeatureOverrides } from "@/lib/platform/user-entitlements";
import { appendUserManagementEvent } from "@/lib/platform/user-management-events";
import { getAllowedUserRolesForWorkspace } from "@/lib/platform/vertical-roles";
import type { UserRole } from "@/lib/roles";

import { millRefusal } from "../errors";
import { MILL_GROUPS, type MillGroupCode } from "./groups";
import { setMillGroups } from "./membership";

/**
 * An admin makes someone's account from the mill's own dashboard: Settings ›
 * Who does what › Add a person. The account and the mill groups are made
 * together, so a person can sign in and land on their own work at once.
 *
 * The owner and a manager make accounts. A manager may add anyone except to
 * the groups that need a higher sign-in role (Management, Accountant, Outside
 * accountant): those stay with the owner. The
 * person's core sign-in role follows their groups, so an admin chooses what
 * the person does at the mill, not a core role:
 *
 *   Accountant, Outside accountant   Finance officer (Books' payment pages)
 *   Management                       Manager (runs the mill, no money rights)
 *   anyone else                      Clerk (the mill's groups decide what they reach)
 */

type Db = PrismaClient;

/** The core role a person with these groups signs in with. */
export function coreRoleFor(groups: readonly MillGroupCode[]): UserRole {
  if (groups.includes("ACCOUNTANT") || groups.includes("AUDITOR")) return "FINANCE_OFFICER";
  if (groups.includes("MANAGEMENT")) return "MANAGER";
  return "CLERK";
}

export interface NewPersonInput {
  companyId: string;
  actor: { id: string; role: string };
  workspace: { workspaceProfile: string | null | undefined; enabledFeatures?: string[] };
  name: string;
  email: string;
  password: string;
  groups: string[];
  /** An HR employee this sign-in belongs to: their name is used when none is typed, and the record is linked to the account. */
  employeeId?: string | null;
}

export async function createMillPerson(db: Db, input: NewPersonInput) {
  const isOwner = input.actor.role === "SUPERADMIN";
  if (!isOwner && input.actor.role !== "MANAGER") throw millRefusal("Only the owner or a manager makes accounts. Ask them to add this person.");
  const employee = input.employeeId
    ? await db.employee.findFirst({ where: { id: input.employeeId, companyId: input.companyId, isActive: true }, select: { id: true, name: true, userId: true } })
    : null;
  if (input.employeeId && !employee) throw millRefusal("That employee was not found.");
  if (employee?.userId) throw millRefusal(`${employee.name} already has a sign-in.`);
  const name = (input.name.trim() || employee?.name || "").trim();
  if (name.length < 2) throw millRefusal("Enter the person's full name.");
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw millRefusal("Enter a working email address: it is how they sign in.");
  if (input.password.length < 8) throw millRefusal("The temporary password is at least 8 characters.");
  const known = new Set<string>(MILL_GROUPS.map((group) => group.code));
  const groups = [...new Set(input.groups)].filter((code): code is MillGroupCode => known.has(code));
  if (!groups.length) throw millRefusal("Choose what this person does at the mill: tick at least one group.");

  const role = coreRoleFor(groups);
  if (!isOwner && role !== "CLERK") throw millRefusal("Only the owner can add someone to Management, Accountant or Outside accountant: those need a higher sign-in role. Add them with the other groups, or ask the owner.");
  if (!getAllowedUserRolesForWorkspace(input.workspace).includes(role)) {
    throw millRefusal(`This workspace does not offer the ${role.toLowerCase().replace("_", " ")} sign-in role that these groups need.`);
  }
  if (await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } })) {
    throw millRefusal("Someone already has an account with that email.");
  }

  const user = await db.user.create({
    data: { companyId: input.companyId, name, email, password: await bcrypt.hash(input.password, 12), role, isActive: true },
    select: { id: true, name: true, email: true, role: true },
  });
  if (employee) await db.employee.update({ where: { id: employee.id }, data: { userId: user.id } });
  await clearUserFeatureOverrides(user.id);
  await repriceCompany(input.companyId);
  await appendUserManagementEvent({
    companyId: input.companyId,
    actorId: input.actor.id,
    actorRole: input.actor.role,
    eventType: "USER_CREATE",
    message: `Created ${role} user ${email} from the mill's Who does what`,
    payload: { userId: user.id, targetRole: role, targetActive: true, groups },
  });
  const saved = await setMillGroups(db, { companyId: input.companyId, actorId: input.actor.id, userId: user.id, groups });
  return { ...user, groups: saved };
}

/**
 * A person with mill groups must sign in with a core role that can reach the
 * mill. Core pins some roles (Sales Rep) to a handful of pages, none of them
 * the mill's, so such a person lands on "Access blocked" whatever their groups
 * say. When their groups are saved, a pinned role is changed to the one their
 * groups call for. Only the owner can give more than Clerk; anyone else
 * saving the groups moves them to Clerk, and the mill's groups do the rest.
 */
export async function alignCoreRole(db: Db, args: { companyId: string; actorId: string; userId: string; groups: readonly MillGroupCode[] }) {
  if (!args.groups.length) return null;
  const user = await db.user.findFirst({ where: { id: args.userId, companyId: args.companyId }, select: { role: true, email: true } });
  if (!user || !(String(user.role) in ROLE_ROUTE_ALLOWLIST)) return null;
  const actor = await db.user.findFirst({ where: { id: args.actorId, companyId: args.companyId }, select: { role: true } });
  const wanted = coreRoleFor(args.groups);
  const role = actor?.role === "SUPERADMIN" ? wanted : "CLERK";
  await db.user.update({ where: { id: args.userId }, data: { role } });
  await appendUserManagementEvent({
    companyId: args.companyId,
    actorId: args.actorId,
    actorRole: actor?.role ?? "UNKNOWN",
    eventType: "USER_CHANGE_ROLE",
    message: `Changed ${user.email ?? "a user"} from ${user.role} to ${role}: the sign-in role could not reach the mill`,
    payload: { userId: args.userId, from: user.role, to: role, groups: args.groups },
  });
  return { from: String(user.role), to: role };
}
