"use client";

import * as React from "react";

import { Empty, Icon, Tabs } from "@/components/core";
import { KitPage } from "@/components/management/ui";
import { getApiErrorMessage } from "@/lib/api-client";
import type { MarketSection } from "@/lib/management/marketplace";
import { PLANS_TABS, plansTabHref, type PlansTab } from "@/lib/platform/plans";

import { PlansCheckout } from "./plans-checkout";
import { PlansDiscover } from "./plans-discover";
import { PlansInvoices } from "./plans-invoices";
import { PlansOverview } from "./plans-overview";

/** What the tab row says. Overview first: it is the page when no tab is named. */
const TAB_LABELS: Record<PlansTab, string> = {
  overview: "Overview",
  discover: "Discover",
  invoices: "Invoices and orders",
  checkout: "Checkout",
};

/**
 * Plans and apps (WK-plans): one route, four tabs, on what the workspace pays
 * for and what it could add. The tabs are links — `?tab=` is the canonical
 * spelling, so a tab is sendable and the back arrow returns to the tab it
 * came from — and every tab a signed-in billing administrator may open, the
 * gate `requirePlansAccess` asked on the server.
 */
export function PlansScreen({ tab, sections, module }: { tab: PlansTab; sections: MarketSection[]; module?: string | null }) {
  return (
    <KitPage title="Plans and apps" mark={<Icon name="bank" />} width={880}>
      <Tabs
        label="Plans and apps"
        value={tab}
        items={PLANS_TABS.map((value) => ({ value, label: TAB_LABELS[value], href: plansTabHref(value) }))}
      />
      <div style={{ paddingTop: 16 }}>
        {tab === "discover" ? (
          <PlansDiscover sections={sections} />
        ) : tab === "invoices" ? (
          <PlansInvoices />
        ) : tab === "checkout" ? (
          <PlansCheckout module={module ?? null} />
        ) : (
          <PlansOverview />
        )}
      </div>
    </KitPage>
  );
}

/**
 * What a tab whose bill has not loaded shows: the skeleton while it loads,
 * the sentence the API returned when it did not. `Empty` carries the title;
 * the error is the API's own message, never a raw object.
 */
export function PlansLoadState({ query }: { query: { isPending: boolean; isError: boolean; error: unknown } }) {
  if (query.isPending) {
    return (
      <div className="page" aria-busy="true">
        <div className="skeleton" style={{ height: 56, maxWidth: 720 }} />
        <div className="skeleton" style={{ height: 240 }} />
      </div>
    );
  }
  if (query.isError) {
    return (
      <Empty icon="warn" title="Plans did not load">
        {getApiErrorMessage(query.error)}
      </Empty>
    );
  }
  return null;
}