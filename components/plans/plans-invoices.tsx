"use client";

import { BillingPaying } from "@/components/preferences/organization/billing-view";

import { PlansLoadState } from "./plans-screen";
import { useBillingPreferences } from "./use-billing";

/**
 * Plans → Invoices and orders: how the workspace pays — the methods it pays
 * by, and what has settled, newest first. There is no invoice document for a
 * tenant's own subscription anywhere in this system (`/api/preferences/billing`
 * says why), so this is the payments that did happen, which is what the
 * board's rows have always shown.
 */
export function PlansInvoices() {
  const query = useBillingPreferences();
  if (query.isPending || query.isError) return <PlansLoadState query={query} />;

  const data = query.data!;
  const nextDate = data.subscription?.currentPeriodEnd ?? data.health.currentPeriodEnd;

  return <BillingPaying payments={data.payments} nextDate={nextDate} />;
}