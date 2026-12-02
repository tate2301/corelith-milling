import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { PageChrome } from "@/components/layout/page-chrome";
import { ManagementShell } from "@/components/settings/management-shell";
import { NeedsYou } from "@/components/settings/needs-you";
import { RecentChanges } from "@/components/settings/recent-changes";
import { Sections } from "@/components/settings/sections";
import { authOptions } from "@/lib/auth";
import { listActivity } from "@/lib/activity/query";
import { isBillingAdmin } from "@/lib/platform/plans";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { canOpenFor } from "@/lib/nav/gate";
import { composeManagement, type ManagementGroupId } from "@/lib/nav/management";
import { getVisibleSettingsNavEntries } from "@/lib/settings/management-nav";
import { needsYouItems } from "@/lib/settings/needs-you";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Management (/management): the Settings home — the Overview page the SE
 * boards draw. **Needs you** — what will not wait, with its action, from the
 * sources that hold it. **Sections** — the workspace's own settings groups,
 * narrowed by the same gates the tree asks. **Recent changes** — who did
 * what, when, for the workspace's administrators.
 *
 * The section groups are the tree's own groups (`composeManagement`), plus
 * Plans and apps for the billing administrator — the boards' eight sections
 * are this workspace's rendering of them. The surface is one navigation:
 * the tree beside the page is the map, and no second rail draws here.
 */
export default async function ManagementPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  await searchParams;

  const user = session.user as {
    id: string;
    companyId: string;
    role?: string;
    enabledFeatures?: string[];
    workspaceProfile?: string;
  };
  const who = { role: user.role, enabledFeatures: user.enabledFeatures, workspaceProfile: user.workspaceProfile };

  const mayReadActivity = isOrgAdminRole(who.role);
  const [items, recent] = await Promise.all([
    needsYouItems(user.companyId, who),
    mayReadActivity
      ? listActivity({ companyId: user.companyId, filters: {}, limit: 4 }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const settings = new Set(getVisibleSettingsNavEntries(who).map((entry) => entry.id));
  const composed = composeManagement({ settings, canOpen: canOpenFor(who) });
  if (isBillingAdmin(who.role)) {
    composed.push({
      id: "plans",
      label: "Plans and apps",
      items: [
        { id: "plans-plan", label: "Plan", icon: "cart", href: "/plans", gate: { kind: "address", href: "/plans" } },
        { id: "plans-discover", label: "Discover", icon: "apps", href: "/plans?tab=discover", gate: { kind: "address", href: "/plans" } },
        { id: "plans-invoices", label: "Orders and invoices", icon: "receipt", href: "/plans?tab=invoices", gate: { kind: "address", href: "/plans" } },
      ],
    });
  }
  // The boards' own section order for the rail: Access first, Plans and apps
  // before Your account (SE-home); the tree's order holds for the tree.
  const SECTION_ORDER: readonly ManagementGroupId[] = [
    "access", "workspace", "finance", "shop", "sales", "pay", "campus", "mine", "compliance", "plans", "account",
  ];
  const groups = [...composed].sort((a, b) => SECTION_ORDER.indexOf(a.id) - SECTION_ORDER.indexOf(b.id));

  // The Settings home rides the surface's own frame (ManagementShell), like
  // every other page in Management: the paint scope, the content column and
  // Esc-to-leave are the surface's, not the page's own to redraw.
  return (
    <ManagementShell>
      <PageChrome title="Management" />
      {/* The frame pads and scrolls the column; the page draws its groups. */}
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10">
        <NeedsYou items={items} />
        <Sections groups={groups} />
        {recent ? <RecentChanges entries={recent.entries} /> : null}
      </div>
    </ManagementShell>
  );
}
