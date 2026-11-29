import type { ExtensionNavContext, ExtensionNavServer } from "@/lib/extensions/server-types";
import { can } from "@/lib/milling/access/groups";
import { millPersonaFor } from "@/lib/milling/access/persona";
import { rowsLeftOut } from "@/lib/milling/access/rows";
import { loadMillAccess } from "@/lib/milling/access/server";
import { prisma } from "@/lib/prisma";

import { milling } from "./index";

/**
 * The mill's sidebar, server side: counts of things waiting for this person
 * (NV01: "Counts on a row are things waiting for someone") and their start
 * page and phone bar (NV03). Registered in extensions/nav-server.ts.
 */
async function access(context: ExtensionNavContext) {
  return loadMillAccess({ id: context.userId, companyId: context.companyId, role: context.role ?? "" });
}

async function badges(context: ExtensionNavContext): Promise<Record<string, string>> {
  const held = await access(context);
  if (!held.canView) return {};
  const companyId = context.companyId;
  const counts: Array<[string, Promise<number> | null]> = [
    ["/milling/intake", can(held, "qc.decide") ? prisma.millingIntake.count({ where: { companyId, status: "AWAITING_QC" } }) : null],
    ["/milling/production", can(held, "batch.approve") ? prisma.millingBatch.count({ where: { companyId, status: "AWAITING_DECISION" } }) : null],
    ["/milling/plan", can(held, "plan.approve") ? prisma.millingProductionOrder.count({ where: { companyId, status: "SUBMITTED" } }) : null],
    ["/milling/exceptions", can(held, "exception.decide") ? prisma.millingException.count({ where: { companyId, status: "OPEN" } }) : null],
    ["/milling/sellers", can(held, "seller.manage") ? prisma.millingSellerTrip.count({ where: { companyId, status: "OUT" } }) : null],
    ["/milling/deliveries", can(held, "delivery.manage") ? prisma.millingDelivery.count({ where: { companyId, status: "DELIVERED" } }) : null],
  ];
  const result: Record<string, string> = {};
  await Promise.all(
    counts.map(async ([href, pending]) => {
      const count = pending ? await pending : 0;
      if (count > 0) result[href] = String(count);
    }),
  );
  return result;
}

/** Every address the mill puts in the sidebar: its own groups, their rows and kids, and rows added into core's groups. */
type Row = { href: string; kids?: Array<{ href: string }> };
const flat = (rows: readonly Row[]): string[] => rows.flatMap((row) => [row.href, ...(row.kids ?? []).map((kid) => kid.href)]);
export const MILL_ROW_HREFS: string[] = [
  ...new Set([...flat(milling.nav?.nodes ?? []), ...(milling.nav?.groups ?? []).flatMap((group) => flat(group.nodes)), ...flat(milling.nav?.additions ?? [])]),
];

/**
 * The mill's sidebar server, with the rows each person does not work with
 * (lib/milling/access/rows.ts). Typed apart from `ExtensionNavServer` so the
 * hook reads the same before and after core learns `hidden`.
 */
export const MILLING_NAV: ExtensionNavServer & { hidden: (context: ExtensionNavContext) => Promise<string[]> } = {
  id: "milling",
  badges,
  persona: async (context) => millPersonaFor(context.role, await access(context)),
  hidden: async (context) => rowsLeftOut(await access(context), MILL_ROW_HREFS),
};
