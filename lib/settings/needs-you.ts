import { readSetup } from "@/lib/books/settings-pages";
import { listMembers } from "@/lib/admin/members";
import { getSubscriptionHealth } from "@/lib/platform/subscription";
import { hasTokenFeature } from "@/lib/platform/gating/token-check";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { prisma } from "@/lib/prisma";

type Who = { role?: string | null; enabledFeatures?: string[] | undefined };

/**
 * Needs you (SE-home): the actionable list at the top of the Management
 * home — what will not wait, with its action. The board's four rows are the
 * exemplars; each is the real state of a real source, so the list draws only
 * what the workspace actually has:
 *
 *   - **Invites not accepted** — members still in the Invited state
 *     (`listMembers`), with Resend.
 *   - **Finance setup** — Books' set-up steps left (`readSetup`), with
 *     Continue; a workspace that runs no Books draws nothing.
 *   - **Plan renewal** — the subscription's current period end
 *     (`getSubscriptionHealth`), with Review.
 *
 * A source that fails answers nothing rather than a wrong row: the list is
 * a summary of sources, not a record of them.
 */
export type NeedsYouItem = {
  id: string;
  title: string;
  detail: string;
  action: { label: string; href: string };
};

const runsBooks = (who: Who) => hasTokenFeature(who.enabledFeatures, "accounting.core");

export async function needsYouItems(companyId: string, who: Who, now = new Date()): Promise<NeedsYouItem[]> {
  const mayInvite = isOrgAdminRole(who.role) && hasTokenFeature(who.enabledFeatures, "admin.user-management.directory");
  const [members, setup, plan] = await Promise.all([
    mayInvite
      ? listMembers(companyId, now)
          .then((rows) => rows.filter((row) => row.state === "Invited"))
          .catch(() => [])
      : Promise.resolve([] as { id: string }[]),
    runsBooks(who)
      ? readSetup(prisma, companyId, { change: false })
          .then((page) => page.steps.filter((step) => !step.done))
          .catch(() => [])
      : Promise.resolve([] as { key: string }[]),
    getSubscriptionHealth(companyId).catch(() => null),
  ]);

  const items: NeedsYouItem[] = [];
  if (members.length > 0) {
    items.push({
      id: "invites",
      title: members.length === 1 ? "1 invite" : `${members.length} invites`,
      detail: "not accepted",
      action: { label: "Resend", href: "/preferences/organization/users" },
    });
  }
  if (setup.length > 0) {
    items.push({
      id: "finance-setup",
      title: "Finance setup",
      detail: `${6 - setup.length} of 6`,
      action: { label: "Continue", href: "/books/settings/setup" },
    });
  }
  if (plan && (plan.state === "EXPIRING_SOON" || plan.state === "IN_GRACE") && plan.currentPeriodEnd) {
    const ends = new Date(plan.currentPeriodEnd);
    items.push({
      id: "plan-renewal",
      title: "Plan renewal",
      detail: ends.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
      action: { label: "Review", href: "/plans" },
    });
  }
  return items;
}
