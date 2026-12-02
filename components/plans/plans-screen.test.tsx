// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BillingPreferences } from "@/lib/preferences/api";
import type { MarketSection } from "@/lib/management/marketplace";
import type { PlansTab } from "@/lib/platform/plans";

import { PlansScreen } from "./plans-screen";
import { PageChromeProvider } from "@/components/layout/page-chrome";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** The bill, as `/api/preferences/billing` would return it for a small shop. */
const BILLING = {
  company: { id: "c1", name: "Gumbo Stores", slug: "gumbo", tenantStatus: "ACTIVE", workspaceProfile: "RETAIL" },
  subscription: {
    id: "s1",
    status: "ACTIVE",
    startedAt: "2026-01-01T00:00:00.000Z",
    currentPeriodStart: "2026-11-15T00:00:00.000Z",
    currentPeriodEnd: "2026-12-15T00:00:00.000Z",
  },
  charges: {
    currency: "USD",
    lines: [{ vertical: "RETAIL", label: "Retail", detail: "Retail, 4 members", amount: 19 }],
    total: 19,
    each: 19,
    members: 4,
    over: false,
    why: "4 members, within the 5 included, so each vertical is $19.",
    withOneMore: 38,
  },
  health: {
    state: "ACTIVE",
    status: "ACTIVE",
    shouldBlock: false,
    warningDays: 14,
    graceDays: 7,
    currentPeriodEnd: "2026-12-15T00:00:00.000Z",
    daysUntilEnd: 14,
    daysOverdue: null,
    reason: "Subscription is active.",
  },
  available: [{ vertical: "CRM", label: "Sales and CRM" }],
  vane: { jobsThisMonth: 3, monthlyAllowance: 100 },
  payments: {
    onlinePaymentsSupported: false as const,
    methods: ["EcoCash"],
    guidance: "Pay the number your Corelith contact sends, and they record it here.",
    invoiceDocumentsSupported: false,
    methodEditable: false,
    history: [],
  },
} as unknown as BillingPreferences;

vi.mock("./use-billing", () => ({
  useBillingPreferences: () => ({ isPending: false, isError: false, error: null, data: BILLING }),
}));

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: null, status: "authenticated", update: undefined }),
}));

const SECTIONS: MarketSection[] = [
  {
    title: "For your shop",
    items: [{ key: "report:1", kind: "reports", name: "Till takings", detail: "A report to make your own", maker: "Corelith", price: "Free", href: "/reports/built/1" }],
  },
];

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function setup(tab: PlansTab) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root!.render(
      <QueryClientProvider client={client}>
        <PageChromeProvider>
          <PlansScreen tab={tab} sections={SECTIONS} />
        </PageChromeProvider>
      </QueryClientProvider>,
    );
  });
}

const tabs = () => [...document.querySelectorAll('[role="tab"]')];
const text = () => document.body.textContent ?? "";

describe("PlansScreen", () => {
  it("draws the four tabs as links, and lights the page's own", () => {
    setup("overview");
    const hrefs = tabs().map((tab) => (tab as HTMLAnchorElement).getAttribute("href"));
    expect(hrefs).toEqual(["/plans", "/plans?tab=discover", "/plans?tab=invoices", "/plans?tab=checkout"]);
    const selected = tabs().filter((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selected.map((tab) => tab.textContent)).toEqual(["Overview"]);
  });

  it("lights Invoices and orders on its own tab", () => {
    setup("invoices");
    expect(tabs().filter((tab) => tab.getAttribute("aria-selected") === "true").map((tab) => tab.textContent)).toEqual([
      "Invoices and orders",
    ]);
  });

  it("shows the bill on Overview: what it pays, and the core modules", () => {
    setup("overview");
    expect(text()).toContain("Gumbo Stores pays $19.00 a month");
    expect(text()).toContain("Core modules");
    expect(text()).toContain("See prices");
  });

  it("shows the catalogue and the verticals on Discover, and opens a quote on Add", () => {
    setup("discover");
    expect(text()).toContain("For your shop");
    expect(text()).toContain("Till takings");
    expect(text()).toContain("Installed");
    expect(text()).toContain("Sales and CRM");

    const add = [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Add")!;
    act(() => add.click());
    expect(text()).toContain("Add Sales and CRM");
    expect(text()).toContain("$19.00 a month");
    expect(text()).toContain("The next invoice, 15 December");
    expect(text()).toContain("$38.00");
  });

  it("shows how it pays on Invoices and orders", () => {
    setup("invoices");
    expect(text()).toContain("Paying");
    expect(text()).toContain("EcoCash");
  });

  it("reviews the quote on Checkout, for the vertical ?module= names", () => {
    setup("checkout");
    expect(text()).toContain("Add Sales and CRM");
    // The board's own rows (WK-checkout): the part of this period, the tax on
    // it, what is due now, and the two actions — Pay, by hand.
    expect(text()).toContain("Due now");
    expect(text()).toContain("Active from");
    expect(text()).toContain("When paid");
    expect(text()).toContain("Each month from then");
    expect(text()).toContain("Pay by");
    expect(text()).toContain("Tax, 15.5%");
  });
});