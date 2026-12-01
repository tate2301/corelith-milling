"use client";

import { Empty } from "@/components/core";
import { quoteForAdding } from "@/lib/platform/plans";

import { PlansQuoteBody, type QuoteSubject } from "./plans-quote";
import { PlansLoadState } from "./plans-screen";
import { useBillingPreferences } from "./use-billing";

/**
 * Plans → Checkout (WK-checkout): the quote review for one vertical the
 * workspace could add. `?module=` names it (Discover's Add is what sends it);
 * without one, the first vertical it does not have stands in, because a
 * checkout with nothing chosen is not a tab. Nothing is paid here — adding is
 * arranged with the Corelith contact, and the new price applies from the next
 * payment — so this page is the figures, not a button that pretends.
 */
export function PlansCheckout({ module }: { module: string | null }) {
  const query = useBillingPreferences();
  if (query.isPending || query.isError) return <PlansLoadState query={query} />;

  const data = query.data!;
  const subject: QuoteSubject | null =
    data.available.find((option) => option.vertical === module) ?? data.available[0] ?? null;

  if (!subject) {
    return (
      <Empty icon="check" title="Everything is installed">
        Every vertical is already on the bill. What can still be added — reports, documents, forms, add-ons — is on Discover.
      </Empty>
    );
  }

  const nextDate = data.subscription?.currentPeriodEnd ?? data.health.currentPeriodEnd;
  const quote = quoteForAdding({ charges: data.charges, nextInvoiceDate: nextDate });

  return (
    <div className="form-sec">
      <header>
        <h2>Add {subject.label}</h2>
        <p>What the bill becomes, from the next payment.</p>
      </header>
      <div className="body" style={{ gap: 16 }}>
        <PlansQuoteBody quote={quote} subject={subject} payments={data.payments} />
      </div>
    </div>
  );
}