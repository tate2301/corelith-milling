import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { PlansScreen } from "@/components/plans/plans-screen";
import type { AuthenticatedSession } from "@/lib/auth-core/types";
import { authOptions } from "@/lib/auth";
import { offeredTemplates } from "@/lib/library/reports";
import { readWorkspaceLibrary } from "@/lib/library/workspace";
import { readMarketplace, verticalName } from "@/lib/management/marketplace";
import { isBillingAdmin, plansTabFrom } from "@/lib/platform/plans";
import { prisma } from "@/lib/prisma";
import { readableSources } from "@/lib/reports/custom/sources";

export const metadata: Metadata = { title: "Plans and apps" };

/**
 * Plans and apps (/plans): the one destination for what the workspace pays
 * for and what it could add (TR-destinations, "The foot"), where Billing and
 * the Marketplace went when their two settings pages dissolved (WK-plans).
 *
 * The route's gate is `billing_admin` — the workspace's own admins and its
 * finance officer (TR-destinations) — asked here over the session because the
 * module itself must stay client-safe (the sidebar reads `isBillingAdmin`
 * from it). The bill is read from `/api/preferences/billing` on the client
 * behind the same authority; Discover's catalogue is read here, because it is
 * the workspace's own data the server already has.
 */
export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = (await getServerSession(authOptions)) as AuthenticatedSession | null;
  if (!session?.user) redirect("/login");
  if (!isBillingAdmin(session.user.role)) redirect("/");

  const params = await searchParams;
  const tab = plansTabFrom(params);
  // `?module=` names the vertical whose quote Checkout reviews (Discover's Add
  // is what sends it).
  const wantedModule = Array.isArray(params.module) ? params.module[0] : params.module;

  // Discover's catalogue: what the workspace can add, from what Corelith has.
  const sections = tab === "discover" ? await readPlansCatalogue(session) : [];

  return <PlansScreen tab={tab} sections={sections} module={wantedModule ?? null} />;
}

/** The Marketplace's own composition, moved in: Corelith's reports, documents and add-ons. */
async function readPlansCatalogue(session: AuthenticatedSession): Promise<ReturnType<typeof readMarketplace>> {
  const sources = await readableSources(session);
  // Corelith's reports in code, then those published to this workspace from the library.
  const reportTemplates = (await offeredTemplates(session, sources)).map((template) => ({
    key: template.key,
    title: template.title,
    description: template.description || null,
  }));
  return readMarketplace(prisma, session.user.companyId, {
    reportTemplates,
    verticalName: verticalName(session.user.workspaceProfile),
    library: await readWorkspaceLibrary(session.user.companyId, session.user.enabledFeatures),
  });
}