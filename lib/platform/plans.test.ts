import { describe, expect, it } from "vitest";

import { composeNav } from "@/lib/nav/compose";
import { NAV_ALIASES } from "@/lib/nav/match";

import { isBillingAdmin, PLANS_TABS, plansTabFrom, plansTabHref, quoteForAdding } from "./plans";

describe("plansTabFrom", () => {
  it("is the four tabs in the board's order, Overview first (WK-plans)", () => {
    expect(PLANS_TABS).toEqual(["overview", "discover", "invoices", "checkout"]);
  });

  it("opens Overview when nothing is named, or something that is not a tab", () => {
    expect(plansTabFrom({})).toBe("overview");
    expect(plansTabFrom({ tab: "" })).toBe("overview");
    expect(plansTabFrom({ tab: "marketplace" })).toBe("overview");
  });

  it("reads ?tab=, the canonical spelling", () => {
    expect(plansTabFrom({ tab: "overview" })).toBe("overview");
    expect(plansTabFrom({ tab: "discover" })).toBe("discover");
    expect(plansTabFrom({ tab: "invoices" })).toBe("invoices");
    expect(plansTabFrom({ tab: "checkout" })).toBe("checkout");
  });

  it("still reads ?view=, the phase-1 stub's spelling, and takes the first of a repeated param", () => {
    expect(plansTabFrom({ view: "discover" })).toBe("discover");
    expect(plansTabFrom({ tab: ["invoices", "checkout"] })).toBe("invoices");
  });
});

describe("plansTabHref", () => {
  it("gives each tab its canonical address; Overview is the route itself", () => {
    expect(plansTabHref("overview")).toBe("/plans");
    expect(plansTabHref("discover")).toBe("/plans?tab=discover");
    expect(plansTabHref("invoices")).toBe("/plans?tab=invoices");
    expect(plansTabHref("checkout")).toBe("/plans?tab=checkout");
  });
});

describe("isBillingAdmin", () => {
  it("is the workspace's own admins and its finance officer, however it is spelt", () => {
    for (const role of ["SUPERADMIN", "MANAGER", "FINANCE_OFFICER"]) {
      expect(isBillingAdmin(role)).toBe(true);
    }
    expect(isBillingAdmin("finance_officer")).toBe(true);
    expect(isBillingAdmin(" MANAGER ")).toBe(true);
  });

  it("is not any other role, an empty answer, or nobody at all", () => {
    for (const role of ["CLERK", "TEACHER", "BURSAR", "SHOP_MANAGER", ""]) {
      expect(isBillingAdmin(role)).toBe(false);
    }
    expect(isBillingAdmin(null)).toBe(false);
    expect(isBillingAdmin(undefined)).toBe(false);
  });
});

describe("quoteForAdding", () => {
  it("prices one more vertical: what it adds a month, and the invoice that is next", () => {
    const quote = quoteForAdding({
      charges: { total: 58, each: 15, currency: "USD" },
      nextInvoiceDate: "2026-12-15",
    });
    expect(quote).toEqual({
      monthly: 15,
      currency: "USD",
      nextInvoice: 73,
      currentTotal: 58,
      nextInvoiceDate: "2026-12-15",
    });
  });

  it("says nothing about the date when the subscription does not", () => {
    const quote = quoteForAdding({ charges: { total: 39, each: 39, currency: "USD" } });
    expect(quote.nextInvoiceDate).toBeNull();
    expect(quote.nextInvoice).toBe(78);
    expect(quote.currentTotal).toBe(39);
  });
});

describe("the legacy addresses (P6-02)", () => {
  it("alias to /plans, the destination both pages moved into", () => {
    expect(NAV_ALIASES["/preferences/organization/billing"]).toBe("/plans");
    expect(NAV_ALIASES["/management/marketplace"]).toBe("/plans");
  });
});

describe("module activation (P6-04)", () => {
  it("adds a product's rows when its pages open, and drops them when they do not", () => {
    const withCrm = composeNav({ canOpen: (href) => href === "/crm" });
    const crm = withCrm.flatMap((group) => group.items).find((node) => node.id === "crm-overview");
    expect(crm?.href).toBe("/crm");

    const without = composeNav({ canOpen: () => false });
    expect(without).toEqual([]);
  });
});