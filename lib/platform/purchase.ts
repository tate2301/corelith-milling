import { prisma } from "@/lib/prisma";
import type { Vertical } from "@prisma/client";
import { FEATURE_CATALOG } from "@/lib/platform/feature-catalog";
import { computeCompanyPricing, recomputeAndPersistCompanyPricing } from "@/lib/platform/entitlements";
import { getClientTemplateDisabledFeatureKeys, getClientTemplateFeatureKeys } from "@/lib/platform/client-templates";
import { purchaseQuote, type PurchaseQuote } from "@/lib/platform/plans";
import { VERTICALS } from "@/lib/platform/verticals";

/**
 * Buying a vertical (WK-checkout): the workspace pays for the part of this
 * period the vertical will run, the vertical goes on the bill from the next
 * invoice, its template's features switch on, and the payment is recorded —
 * cash or cheque, taken by hand (`payments.methods`), which is the only way
 * this platform settles a subscription today.
 *
 * Features are switched on, never off: the template's `disabledFeatureKeys`
 * describe a workspace that is *only* this vertical — a shop that adds the
 * CRM keeps its till, and must.
 */

const PURCHASE_REFERENCE_PREFIX = "purchase:";

/** A vertical that can be bought: one of the six products, never GENERAL. */
export function purchasableVertical(vertical: string): Vertical | null {
  if (vertical === "GENERAL") return null;
  return vertical in VERTICALS ? (vertical as Vertical) : null;
}

/** The checkout's figures for one vertical, from the bill the workspace pays today. */
export async function quoteVerticalPurchase(companyId: string, vertical: string): Promise<
  | (PurchaseQuote & {
      vertical: Vertical;
      label: string;
      /** The next invoice: what the bill becomes, and when it is raised. */
      nextInvoice: { amount: number; date: string | null };
    })
  | null
> {
  const wanted = purchasableVertical(vertical);
  if (!wanted) return null;
  const [pricing, subscription] = await Promise.all([
    computeCompanyPricing(companyId),
    prisma.companySubscription.findFirst({
      where: { companyId },
      orderBy: { updatedAt: "desc" },
      select: { currentPeriodStart: true, currentPeriodEnd: true },
    }),
  ]);
  // An installed vertical has no figure: there is nothing to buy.
  if (pricing.lines.some((line) => line.vertical === wanted)) return null;
  const figures = purchaseQuote({
    each: pricing.each,
    currency: pricing.currency,
    currentPeriodStart: subscription?.currentPeriodStart?.toISOString() ?? null,
    currentPeriodEnd: subscription?.currentPeriodEnd?.toISOString() ?? null,
  });
  return {
    ...figures,
    vertical: wanted,
    label: VERTICALS[wanted].label,
    nextInvoice: {
      amount: pricing.total + pricing.each,
      date: subscription?.currentPeriodEnd?.toISOString() ?? null,
    },
  };
}

/** The latest purchase the workspace paid for by hand, for the banner that greets it. */
export async function latestManualPurchase(companyId: string) {
  const payment = await prisma.subscriptionPayment.findFirst({
    where: { companyId, providerReference: { startsWith: PURCHASE_REFERENCE_PREFIX } },
    orderBy: { createdAt: "desc" },
    select: { id: true, amount: true, currency: true, paidAt: true, provider: true, providerReference: true },
  });
  if (!payment) return null;
  const vertical = payment.providerReference.slice(PURCHASE_REFERENCE_PREFIX.length) as Vertical;
  return { ...payment, vertical, label: VERTICALS[vertical]?.label ?? vertical };
}

/** One vertical, enabled feature by feature flag — `setFeature`'s upserts without the console's audit stack. */
async function enableFeatures(companyId: string, featureKeys: readonly string[], reason: string) {
  if (featureKeys.length === 0) return;
  // One transaction, not a round trip per feature: a template carries a
  // hundred keys, and a sequential loop of standalone upserts costs a
  // round trip each (purchase.test times out on it).
  await prisma.$transaction(async (tx) => {
    for (const featureKey of featureKeys) {
      const catalog = FEATURE_CATALOG.find((feature) => feature.key === featureKey);
      const data = {
        name: catalog?.name ?? featureKey,
        description: catalog?.description ?? `Feature flag for ${featureKey}`,
        domain: catalog?.domain ?? null,
        defaultEnabled: catalog?.defaultEnabled ?? false,
        isActive: true,
      };
      const feature = await tx.platformFeature.upsert({
        where: { key: featureKey },
        update: data,
        create: { key: featureKey, ...data },
        select: { id: true },
      });
      await tx.companyFeatureFlag.upsert({
        where: { companyId_featureId: { companyId, featureId: feature.id } },
        update: { isEnabled: true, reason },
        create: { companyId, featureId: feature.id, isEnabled: true, reason },
      });
    }
  });
}

export type PurchaseVerticalResult = {
  vertical: Vertical;
  label: string;
  paymentId: string;
  amount: number;
  currency: string;
  /** The figure the bill carries from the next invoice. */
  monthly: number;
};

/**
 * Buy one vertical for a workspace: the payment is recorded as settled by
 * hand (`method` — "Cash" or "Cheque", from `payments.methods`), the vertical
 * joins the bill, its template's features switch on, and the price is
 * recomputed. Nothing is disabled — see the module note.
 *
 * The caller owns the authority: a billing administrator alone (the route
 * asks, over the session).
 */
export async function purchaseVertical({
  companyId,
  vertical,
  method,
}: {
  companyId: string;
  vertical: string;
  /** How the workspace paid by hand — "Cash" or "Cheque". */
  method: string;
}): Promise<PurchaseVerticalResult | null> {
  const quote = await quoteVerticalPurchase(companyId, vertical);
  if (!quote) return null;

  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
  if (!company) return null;

  const definition = VERTICALS[quote.vertical];
  const templateFeatures = getClientTemplateFeatureKeys(definition.templateCode);
  const disabled = new Set(getClientTemplateDisabledFeatureKeys(definition.templateCode));
  const reason = `Purchased ${quote.label}`;

  // The vertical joins the bill (idempotent: an installed vertical was refused
  // by the quote — there is nothing left to buy).
  await prisma.companyVertical.upsert({
    where: { companyId_vertical: { companyId, vertical: quote.vertical } },
    update: {},
    create: { companyId, vertical: quote.vertical },
  });

  // Its template's features switch on, except the ones its own template
  // holds back — and never anything another vertical already switched on.
    await enableFeatures(companyId, templateFeatures.filter((key) => !disabled.has(key)), reason);

  // The payment: settled by hand the day it was taken. The idempotency key
  // is ours alone — one per purchase attempt, never a gateway's.
  const payment = await prisma.subscriptionPayment.create({
    data: {
      companyId,
      provider: method,
      providerReference: `${PURCHASE_REFERENCE_PREFIX}${quote.vertical}`,
      idempotencyKey: crypto.randomUUID(),
      amount: quote.dueNow,
      currency: quote.currency,
      status: "PAID",
      paidAt: new Date(),
      periodMonths: 1,
    },
    select: { id: true },
  });

  // The bill the next invoice carries.
  await recomputeAndPersistCompanyPricing(companyId);

  return {
    vertical: quote.vertical,
    label: quote.label,
    paymentId: payment.id,
    amount: quote.dueNow,
    currency: quote.currency,
    monthly: quote.monthly,
  };
}