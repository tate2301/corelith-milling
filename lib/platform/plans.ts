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
 *
 * Client-safe by design: the sidebar (`shell-nav.tsx`) reads `isBillingAdmin`
 * from here, so this module may not import the server's session stack — the
 * route gate lives in the page, over `getServerSession`.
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

/* ---------------------------------------------------------------------- *
 * The checkout's figures (WK-checkout)
 *
 * The board draws a real purchase: "Sales and CRM, 15 of 30 days / US$7.50 /
 * Tax, 15.5% / US$1.16 / Due now / US$8.66 … Pay US$8.66". The first period
 * is charged for the days of it the vertical will run; the tax is on that;
 * what is due now is the two together; and the vertical is active from when
 * it is paid.
 * ---------------------------------------------------------------------- */

/** The tax on a purchase: 15.5%, as the board draws it. */
export const PURCHASE_TAX_RATE = 0.155;

/** Two decimal places of money, on the amounts a purchase works with. */
export function money2(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export type PurchaseQuote = {
  /** What the vertical adds to the bill, a month. */
  monthly: number;
  currency: string;
  /**
   * The part of the current period the vertical runs: "15 of 30 days". Null
   * when the subscription names no period — the month is charged whole.
   */
  portion: { daysLeft: number; daysInPeriod: number } | null;
  /** The monthly charge × the portion of the period left (`US$7.50`). */
  prorated: number;
  /** Tax on the prorated charge (`US$1.16`). */
  tax: number;
  /** The prorated charge and its tax together (`US$8.66`). */
  dueNow: number;
};

/**
 * What buying a vertical costs today: the part of this period it would run
 * for, the tax on it, and what is due now. `currentPeriodStart`/`End` are the
 * subscription's own dates; without them the first month is charged whole.
 */
export function purchaseQuote({
  each,
  currency,
  currentPeriodStart,
  currentPeriodEnd,
  now = Date.now(),
}: {
  each: number;
  currency: string;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  now?: number;
}): PurchaseQuote {
  const start = currentPeriodStart ? Date.parse(currentPeriodStart) : NaN;
  const end = currentPeriodEnd ? Date.parse(currentPeriodEnd) : NaN;
  const daysInPeriod = Number.isFinite(start) && Number.isFinite(end)
    ? Math.max(1, Math.round((end - start) / 86_400_000))
    : null;
  const daysLeft = Number.isFinite(end)
    ? Math.max(0, Math.ceil((end - now) / 86_400_000))
    : null;
  const prorated =
    daysInPeriod && daysLeft !== null
      ? money2((each * daysLeft) / daysInPeriod)
      : each;
  const tax = money2(prorated * PURCHASE_TAX_RATE);
  return {
    monthly: each,
    currency,
    portion: daysInPeriod && daysLeft !== null ? { daysLeft, daysInPeriod } : null,
    prorated,
    tax,
    dueNow: money2(prorated + tax),
  };
}

/** "15 of 30 days" — the portion as the board draws it. */
export function portionWords(portion: PurchaseQuote["portion"]): string | null {
  if (!portion) return null;
  return `${portion.daysLeft} of ${portion.daysInPeriod} days`;
}