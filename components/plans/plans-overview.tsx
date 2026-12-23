"use client";

import * as React from "react";

import {
  BillingCoreModules,
  BillingHealthBanner,
  BillingLede,
  BillingVerticals,
} from "@/components/preferences/organization/billing-view";
import { PriceDialog } from "@/components/preferences/organization/price-dialog";

import { PlansLoadState } from "./plans-screen";
import { useBillingPreferences } from "./use-billing";

/**
 * Plans → Overview (WK-plans): the subscription the workspace runs — what it
 * pays a month and why, and the core modules every workspace has. The bill's
 * own history is on Invoices and orders; what it could add is on Discover.
 */
export function PlansOverview() {
  const query = useBillingPreferences();
  const [priceOpen, setPriceOpen] = React.useState(false);
  if (query.isPending || query.isError) return <PlansLoadState query={query} />;

  const data = query.data!;
  const nextDate = data.subscription?.currentPeriodEnd ?? data.health.currentPeriodEnd;

  return (
    <>
      <BillingHealthBanner health={data.health} nextDate={nextDate} />
      <BillingLede data={data} />
      <BillingVerticals charges={data.charges} onAskPrice={() => setPriceOpen(true)} />
      <BillingCoreModules vane={data.vane} />
      <PriceDialog open={priceOpen} onOpenChange={setPriceOpen} charges={data.charges} />
    </>
  );
}