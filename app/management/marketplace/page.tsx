import { redirect } from "next/navigation";

import { requirePreferencesAccess } from "@/lib/preferences/server";

/**
 * The Marketplace moved to Plans and apps (phase 6): its catalogue is
 * Discover. The gate is the one the page always had, so a bookmark lands on
 * /plans for exactly the people who could open the Marketplace.
 */
export default async function MarketplaceManagementRedirectPage() {
  await requirePreferencesAccess("marketplace");
  redirect("/plans?tab=discover");
}