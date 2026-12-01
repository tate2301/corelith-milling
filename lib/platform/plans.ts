import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";

/**
 * Plans and apps (/plans): the one route for what the workspace pays for and
 * what it could add (TR-destinations, "The foot").
 *
 * Three of the tabs are pages that already existed — Billing's subscription
 * board, the Marketplace's catalogue, the payments history Billing drew at its
 * foot — moved in as tabs rather than left as two settings pages a billing
 * administrator had to know the way between. The fourth, Checkout, is the
 * quote for adding a vertical: what the next invoice becomes, worked out live
 * from the same pricing Billing has always read.
 */
export const PLANS_TABS = ["overview", "discover", "invoices", "checkout"] as const;

export type PlansTab = (typeof PLANS_TABS)[number];

export function isPlansTab(value: string | null | undefined): value is PlansTab {
  return (PLANS_TABS as readonly string[]).includes(value ?? "");
}

/** The canonical address of each tab; Overview is the route itself. */
export const PLANS_HREF: Record<PlansTab, string> = {
  overview: "/plans",
  discover: "/plans?tab=discover",
  invoices: "/plans?tab=invoices",
  checkout: "/plans?tab=checkout",
};

export function plansTabHref(tab: PlansTab): string {
  return PLANS_HREF[tab];
}

type Query = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * The tab the page is on. `?tab=` is the canonical spelling; `?view=` is the
 * one the phase-1 stub forwarded with, and a bookmark that still carries it
 * keeps working. Anything else is Overview.
 */
export function plansTabFrom(search: Query): PlansTab {
  const tab = first(search.tab) ?? first(search.view);
  return isPlansTab(tab) ? tab : "overview";
}

/* ---------------------------------------------------------------------- *
 * billing_admin
 *
 * A billing administrator is who may open Plans and apps at all: the
 * workspace's own admins plus its finance officer. It is an authority of the
 * workspace — asked of the role alone, never of the feature gates that decide
 * which app pages exist — because what it guards (the subscription, the
 * invoices, the price of another vertical) is money the workspace owes, not
 * screens inside a module someone bought.
 * ---------------------------------------------------------------------- */

/** SUPERADMIN is the company owner; MANAGER and FINANCE_OFFICER are the workspace's billing administrators. */
export const BILLING_ADMIN_ROLES = ["SUPERADMIN", "MANAGER", "FINANCE_OFFICER"] as const;

export function isBillingAdmin(role: string | null | undefined): boolean {
  return (BILLING_ADMIN_ROLES as readonly string[]).includes(String(role ?? "").trim().toUpperCase());
}

/**
 * The session of a billing administrator, or a redirect: to login when nobody
 * is signed in, to Home when the person is not one. The route asks this; the
 * API asks `isBillingAdmin` itself so it never depends on a page render.
 */
export async function requirePlansAccess() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect("/login");
  }
  if (!isBillingAdmin((session.user as { role?: string | null }).role)) {
    redirect("/");
  }
  return session;
}

/* ---------------------------------------------------------------------- *
 * The quote for adding a vertical (WK-checkout)
 * ---------------------------------------------------------------------- */

export type PlansQuoteInput = {
  /** What the workspace pays a month: its verticals at the rate its member count sets. */
  charges: { total: number; each: number; currency: string };
  /** When the next invoice is raised (`subscription.currentPeriodEnd`), when it is known. */
  nextInvoiceDate?: string | null;
};

/** The quote for one more vertical: what it adds a month and what the next invoice becomes. */
export type PlansQuote = {
  /** What the vertical itself adds to the bill, a month. */
  monthly: number;
  currency: string;
  /** What the next invoice becomes: today's total plus the vertical. */
  nextInvoice: number;
  /** What the bill is today, without it. */
  currentTotal: number;
  /** The next invoice's date, when it is known. */
  nextInvoiceDate: string | null;
};

/**
 * What adding a vertical costs. Nothing is charged on the spot: the new price
 * applies from the next payment (`PriceDialog`'s own words), so the quote is
 * the two figures that change — the monthly bill, and the invoice that is
 * next — plus the date, when the subscription says one.
 */
export function quoteForAdding({ charges, nextInvoiceDate }: PlansQuoteInput): PlansQuote {
  return {
    monthly: charges.each,
    currency: charges.currency,
    nextInvoice: charges.total + charges.each,
    currentTotal: charges.total,
    nextInvoiceDate: nextInvoiceDate ?? null,
  };
}