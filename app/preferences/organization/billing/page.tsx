import { redirect } from "next/navigation";

import { requirePreferencesAccess } from "@/lib/preferences/server";

/**
 * Billing moved to Plans and apps (phase 6): the subscription board is its
 * Overview, the payments history its Invoices and orders. The gate is the one
 * the page always had — `requirePreferencesAccess("billing")`, which is the
 * billing_admin set — so a bookmark lands on /plans for exactly the people
 * who could open the page it replaced.
 */
export default async function PreferencesBillingRedirectPage() {
  await requirePreferencesAccess("billing");
  redirect("/plans");
}