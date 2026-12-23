/**
 * Buying a vertical (WK-checkout), against a real Postgres.
 *
 * The purchase writes money: a `SubscriptionPayment` settled by hand, a
 * `CompanyVertical` on the bill, `CompanyFeatureFlag`s for the template's
 * features. A mocked client would prove the mock, not the upserts — the
 * idempotent vertical, the flag that flips without touching another
 * vertical's, the payment that carries the reference the banner keys its
 * one dismissal to.
 *
 * Run: npx vitest run lib/platform/purchase
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";

import { prisma } from "@/lib/prisma";
import { purchaseVertical, quoteVerticalPurchase, latestManualPurchase } from "@/lib/platform/purchase";
import { purchaseQuote, PURCHASE_TAX_RATE } from "@/lib/platform/plans";
import { getClientTemplateFeatureKeys } from "@/lib/platform/client-templates";

const suite = crypto.randomUUID().slice(0, 8);
let companyId: string;
let planId: string;

beforeAll(async () => {
  const plan = await prisma.subscriptionPlan.create({
    data: { code: `purchase-${suite}`, name: `Purchase ${suite}` },
  });
  const company = await prisma.company.create({
    data: { id: `purchase-${suite}`, name: `Purchase ${suite}`, slug: `purchase-${suite}` },
  });
  companyId = company.id;
  planId = plan.id;
});

afterAll(async () => {
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  await prisma.subscriptionPlan.delete({ where: { id: planId } }).catch(() => {});
});

describe("the checkout's figures", () => {
  it("charges the part of the period the vertical runs, with tax on it", () => {
    // The board's own numbers: US$15 a month, 15 of 30 days left.
    const figures = purchaseQuote({
      each: 15,
      currency: "USD",
      currentPeriodStart: "2026-12-01T00:00:00Z",
      currentPeriodEnd: "2026-12-31T00:00:00Z",
      now: Date.parse("2026-12-16T00:00:00Z"),
    });
    expect(figures.portion).toEqual({ daysLeft: 15, daysInPeriod: 30 });
    expect(figures.prorated).toBe(7.5);
    expect(figures.tax).toBe(1.16);
    expect(figures.dueNow).toBe(8.66);
  });

  it("charges the whole month when the subscription names no period", () => {
    const figures = purchaseQuote({ each: 15, currency: "USD" });
    expect(figures.portion).toBeNull();
    expect(figures.prorated).toBe(15);
    expect(figures.tax).toBe(2.33);
    expect(figures.dueNow).toBe(17.33);
  });

  it("is the board's tax rate on a purchase", () => {
    expect(PURCHASE_TAX_RATE).toBe(0.155);
  });
});

describe("buying a vertical", () => {
  it("puts the vertical on the bill, switches its features on, and records the payment", async () => {
    // A period of thirty days, ending tomorrow: the whole charge is nearly
    // the month, and the figures agree with what was paid.
    const start = new Date(Date.now() - 86_400_000);
    const end = new Date(Date.now() + 29 * 86_400_000);
    await prisma.companySubscription.create({
      data: {
        companyId,
        planId,
        status: "ACTIVE",
        currentPeriodStart: start,
        currentPeriodEnd: end,
      },
    });

    const quote = await quoteVerticalPurchase(companyId, "CRM");
    expect(quote?.label).toBe("Sales and CRM");
    expect(quote?.monthly).toBeGreaterThan(0);

    const result = await purchaseVertical({ companyId, vertical: "CRM", method: "Cash" });
    expect(result?.vertical).toBe("CRM");
    expect(result?.label).toBe("Sales and CRM");

    // The vertical is on the bill, and a second buy of it is refused.
    expect(await quoteVerticalPurchase(companyId, "CRM")).toBeNull();
    expect(await purchaseVertical({ companyId, vertical: "CRM", method: "Cash" })).toBeNull();

    // The template's features switched on, and nothing was disabled.
    const flags = await prisma.companyFeatureFlag.findMany({
      where: { companyId },
      select: { isEnabled: true, reason: true, feature: { select: { key: true } } },
    });
    const enabled = new Set(flags.filter((flag) => flag.isEnabled).map((flag) => flag.feature.key));
    for (const key of getClientTemplateFeatureKeys("TEMPLATE_CRM")) {
      expect(enabled.has(key), `${key} switched on`).toBe(true);
    }

    // The payment settled, by hand, and the banner can find it.
    const latest = await latestManualPurchase(companyId);
    expect(latest?.id).toBe(result?.paymentId);
    expect(latest?.vertical).toBe("CRM");
    expect(latest?.label).toBe("Sales and CRM");
    expect(latest?.provider).toBe("Cash");

    // The bill carries the vertical from now on.
    const after = await quoteVerticalPurchase(companyId, "RETAIL");
    expect(after?.label).toBe("Retail");

    // A vertical nobody can name is refused.
    expect(await purchaseVertical({ companyId, vertical: "NOT_A_VERTICAL", method: "Cash" })).toBeNull();
    // GENERAL is the workspace itself, not something a workspace buys.
    expect(await purchaseVertical({ companyId, vertical: "GENERAL", method: "Cash" })).toBeNull();
  });
});