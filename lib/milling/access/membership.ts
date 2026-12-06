import type { Prisma, PrismaClient } from "@prisma/client";

import { writeMillAuditEvent } from "@/lib/milling/audit/write";
import { clearManagedUserFeatureOverride, setManagedUserFeatureOverride } from "@/lib/platform/user-entitlements";

import { isMillGroupCode, MILL_GROUP_CODES, type MillGroupCode } from "./groups";

type Db = PrismaClient | Prisma.TransactionClient;

export interface MillMemberRow {
  userId: string;
  name: string;
  email: string | null;
  role: string;
  isActive: boolean;
  groups: MillGroupCode[];
}

/** Everyone in the workspace who can sign in, with their mill groups. */
export async function listMillMembers(db: Db, companyId: string): Promise<MillMemberRow[]> {
  const [users, rows] = await Promise.all([
    db.user.findMany({
      where: { companyId, email: { not: null } },
      select: { id: true, name: true, email: true, role: true, isActive: true },
      orderBy: { name: "asc" },
    }),
    db.millingGroupMember.findMany({ where: { companyId }, select: { userId: true, groupCode: true } }),
  ]);
  const byUser = new Map<string, MillGroupCode[]>();
  for (const row of rows) {
    if (!isMillGroupCode(row.groupCode)) continue;
    byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row.groupCode]);
  }
  return users.map((user) => ({
    userId: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    groups: MILL_GROUP_CODES.filter((code) => byUser.get(user.id)?.includes(code)),
  }));
}

export class MillMembershipError extends Error {}

/** The feature that opens the mill. */
const MILL_FEATURE = "milling.home";

/**
 * Core pages a clerk's sign-in reaches that are not the mill's: the staff
 * list and attendance, the reports hub and Stores' pages. Each person sees
 * only their own work (Grandmeal spec, Permissions), so what their groups do
 * not use is switched off for them. A person's role still decides the rest.
 */
const CORE_FEATURES = ["hr.employees", "hr.attendance", "reports.dashboard", "reports.stores-movements", "stores.dashboard", "stores.inventory", "stores.issue", "stores.movements", "stores.receive"] as const;
const ALL_CORE: readonly string[] = CORE_FEATURES;
const STORES_PAGES = ["stores.dashboard", "stores.inventory", "stores.issue", "stores.movements", "stores.receive", "reports.stores-movements"];

/** The core features each group uses; the rest are off for someone who holds only groups that do not. */
export const CORE_FEATURES_USED: Record<MillGroupCode, readonly string[]> = {
  MANAGEMENT: ALL_CORE,
  DIRECTOR: ALL_CORE,
  SUPERVISOR: ["hr.employees", "hr.attendance", "reports.dashboard"],
  STORES: [...STORES_PAGES, "reports.dashboard"],
  QUALITY: ["reports.dashboard"],
  OPERATOR: [],
  DISPATCH: [],
  DRIVER: [],
  SALES_REP: [],
  ACCOUNTANT: ["reports.dashboard", "reports.stores-movements"],
  MARKETING: [],
  SECURITY: [],
  AUDITOR: ["reports.dashboard", "reports.stores-movements", "stores.movements"],
  ADMIN: ["hr.employees", "reports.dashboard"],
};

/**
 * Core gives each role a fixed set of features: a clerk or an operator does
 * not get the mill's. A person in a mill group gets it as a per-user
 * override, so their group, not their role, decides whether they reach the
 * mill. Out of every group, the override goes and the role decides again.
 * Owners and managers have it by role already.
 */
async function syncMillFeature(db: PrismaClient, args: { companyId: string; userId: string; inAGroup: boolean; groups?: readonly MillGroupCode[] }) {
  const user = await db.user.findUnique({ where: { id: args.userId }, select: { role: true } });
  if (!user) return;
  await syncCoreFeatures(args.companyId, args.userId, user.role, args.inAGroup ? (args.groups ?? []) : []);
  if (args.inAGroup) {
    try {
      await setManagedUserFeatureOverride({ companyId: args.companyId, userId: args.userId, role: user.role, featureKey: MILL_FEATURE, isEnabled: true });
    } catch (error) {
      // A workspace without the mill: the groups are kept for when it has it.
      if (!(error instanceof Error && error.message === "FEATURE_NOT_ENABLED_FOR_COMPANY")) throw error;
    }
  } else {
    await clearManagedUserFeatureOverride(args.userId, MILL_FEATURE);
  }
}

/**
 * What their groups do not use is off; what they use follows their role. The
 * owner is never trimmed, and a person in no group follows their role in full.
 */
async function syncCoreFeatures(companyId: string, userId: string, role: string, groups: readonly MillGroupCode[]) {
  const used = new Set(groups.flatMap((code) => CORE_FEATURES_USED[code]));
  // Together: each is its own small write, and a person's groups are saved from a screen.
  await Promise.all(
    CORE_FEATURES.map(async (featureKey) => {
      if (role === "SUPERADMIN" || used.has(featureKey) || groups.length === 0) {
        await clearManagedUserFeatureOverride(userId, featureKey);
        return;
      }
      try {
        await setManagedUserFeatureOverride({ companyId, userId, role, featureKey, isEnabled: false });
      } catch (error) {
        // A workspace without that page has nothing to switch off.
        if (!(error instanceof Error && error.message === "FEATURE_NOT_ENABLED_FOR_COMPANY")) throw error;
      }
    }),
  );
}

/**
 * Put a person in exactly these groups: adds the missing ones, removes the
 * rest, and records the change on the audit chain. Refuses a person from
 * another workspace. Their access to the mill follows (`syncMillFeature`).
 */
export async function setMillGroups(
  db: PrismaClient,
  args: { companyId: string; actorId: string; userId: string; groups: string[] },
): Promise<MillGroupCode[]> {
  const unknown = args.groups.filter((code) => !isMillGroupCode(code));
  if (unknown.length) throw new MillMembershipError(`Unknown group: ${unknown.join(", ")}`);
  const wanted = MILL_GROUP_CODES.filter((code) => args.groups.includes(code));
  const saved = await writeMillGroups(db, args, wanted);
  await syncMillFeature(db, { companyId: args.companyId, userId: args.userId, inAGroup: saved.length > 0, groups: saved });
  return saved;
}

async function writeMillGroups(
  db: PrismaClient,
  args: { companyId: string; actorId: string; userId: string },
  wanted: MillGroupCode[],
): Promise<MillGroupCode[]> {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findFirst({ where: { id: args.userId, companyId: args.companyId }, select: { id: true } });
    if (!user) throw new MillMembershipError("That person is not in this workspace.");

    const current = await tx.millingGroupMember.findMany({
      where: { userId: args.userId, companyId: args.companyId },
      select: { groupCode: true },
    });
    const before = current.map((row) => row.groupCode);
    const added = wanted.filter((code) => !before.includes(code));
    const removed = before.filter((code) => !(wanted as string[]).includes(code));
    if (!added.length && !removed.length) return wanted;

    if (removed.length) {
      await tx.millingGroupMember.deleteMany({
        where: { userId: args.userId, companyId: args.companyId, groupCode: { in: removed } },
      });
    }
    if (added.length) {
      await tx.millingGroupMember.createMany({
        data: added.map((groupCode) => ({
          companyId: args.companyId,
          userId: args.userId,
          groupCode,
          createdById: args.actorId,
        })),
      });
    }
    await writeMillAuditEvent(
      {
        companyId: args.companyId,
        actorId: args.actorId,
        eventType: "milling.groups.changed",
        entityType: "User",
        entityId: args.userId,
        payload: { added, removed },
      },
      tx,
    );
    return wanted;
  });
}
