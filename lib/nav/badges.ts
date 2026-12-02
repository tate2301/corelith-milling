import type { PrismaClient } from "@prisma/client";

import { myWork, type WorkWho } from "@/lib/work/my-work";

/**
 * The figures beside the sidebar's rows, for the destinations no module owns
 * (TR-slots rule 5): what needs this person, never a total.
 *
 * My work's count is the Inbox tab's — the things waiting for a yes, Vane's
 * open cards, and what is due today, overdue included. Not how many tasks
 * exist, not how many reports have been sent: those are totals, and a count
 * over them says nothing about what a person should do next.
 */

/** The addresses this module counts for, keyed as the sidebar reads them. */
export const MY_WORK_HREF = "/work";

/**
 * The badges for one person: `{ "/work": "3" }` when something needs them,
 * nothing at all when it does not. A count of 0 leaves the row bare.
 */
export async function navBadges(
  db: Pick<PrismaClient, "crmTask" | "crmDailyReport" | "vaneItem" | "vaneTopicStop" | "approvalAction">,
  who: WorkWho,
): Promise<Record<string, string>> {
  const view = await myWork(db, who, "inbox");
  const count = view.counts.inbox;
  return count > 0 ? { [MY_WORK_HREF]: String(count) } : {};
}