"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

import { Button, Empty } from "@/components/core";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { purchaseQuote, quoteForAdding, PURCHASE_TAX_RATE } from "@/lib/platform/plans";
import { money } from "@/components/preferences/organization/billing-view";

import { PlansLoadState } from "./plans-screen";
import { useBillingPreferences } from "./use-billing";

const cellHead = "py-2 text-left font-normal text-[var(--text-strong)]";
const cellMoney = "py-2 text-right font-mono tabular-nums";

const dayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

/**
 * Plans → Checkout (WK-checkout): the quote review for one vertical the
 * workspace could add, and the purchase itself. `?module=` names it
 * (Discover's Add is what sends it); without one, the first vertical it does
 * not have stands in, because a checkout with nothing chosen is not a tab.
 *
 * The board's figures: the part of this period the vertical would run
 * ("Sales and CRM, 15 of 30 days"), the tax on it, what is due now, active
 * from when it is paid, and the bill the next invoice carries. Paying settles
 * by hand — cash or cheque, the only way this platform takes a subscription
 * — records the payment, switches the vertical's features on, and greets the
 * workspace with the banner (ST-buy) that asks who may use it.
 */
export function PlansCheckout({ module }: { module: string | null }) {
  const query = useBillingPreferences();
  const queryClient = useQueryClient();
  const { update: updateSession } = useSession();
  const [method, setMethod] = React.useState<string | null>(null);
  const [paying, setPaying] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [paid, setPaid] = React.useState<string | null>(null);

  if (query.isPending || query.isError) return <PlansLoadState query={query} />;

  const data = query.data!;
  const subject = data.available.find((option) => option.vertical === module) ?? data.available[0] ?? null;

  if (!subject) {
    return (
      <Empty icon="check" title="Everything is installed">
        Every vertical is already on the bill. What can still be added — reports, documents, forms, add-ons — is on Discover.
      </Empty>
    );
  }

  const nextDate = data.subscription?.currentPeriodEnd ?? data.health.currentPeriodEnd ?? null;
  const figures = purchaseQuote({
    each: data.charges.each,
    currency: data.charges.currency,
    currentPeriodStart: data.subscription?.currentPeriodStart ?? null,
    currentPeriodEnd: data.subscription?.currentPeriodEnd ?? null,
  });
  const monthly = quoteForAdding({ charges: data.charges, nextInvoiceDate: nextDate });
  const chosen = method ?? data.payments.methods[0] ?? "Cash";

  const pay = async () => {
    setPaying(true);
    setError(null);
    try {
      await fetchJson(`/api/preferences/billing/purchase`, {
        method: "POST",
        body: JSON.stringify({ vertical: subject.vertical, method: chosen }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["preferences", "billing"] }),
        queryClient.invalidateQueries({ queryKey: ["onboarding", "status"] }),
      ]);
      await updateSession?.();
      setPaid(`${money(figures.dueNow, figures.currency)} by ${chosen.toLowerCase()}`);
    } catch (failure) {
      setError(getApiErrorMessage(failure, "The purchase did not go through. Try again."));
    } finally {
      setPaying(false);
    }
  };

  if (paid) {
    return (
      <Empty icon="check" title={`${subject.label} is on`}>
        {paid}. The bill carries it from the next invoice ({money(monthly.nextInvoice, monthly.currency)} a month
        {monthly.nextInvoiceDate ? `, ${dayMonth(monthly.nextInvoiceDate)}` : ""}), and everyone the workspace
        invites sees it now. Choose who can use it in {" "}
        <a className="underline underline-offset-2" href="/management/users">
          Users and roles
        </a>
        .
      </Empty>
    );
  }

  return (
    <div className="form-sec">
      <header>
        <h2>Add {subject.label}</h2>
        <p>What it costs today, and what the bill becomes.</p>
      </header>
      <div className="body" style={{ gap: 16 }}>
        <table className="w-full border-y border-[var(--border)] text-sm">
          <caption className="sr-only">What adding {subject.label} costs</caption>
          <tbody className="divide-y divide-[var(--border)]">
            <tr>
              <th scope="row" className={cellHead}>
                {subject.label}, {figures.portion ? `${figures.portion.daysLeft} of ${figures.portion.daysInPeriod} days` : "this month"}
              </th>
              <td className={cellMoney}>{money(figures.prorated, figures.currency)}</td>
            </tr>
            <tr>
              <th scope="row" className={cellHead}>
                Tax, {(PURCHASE_TAX_RATE * 100).toFixed(1)}%
              </th>
              <td className={cellMoney}>{money(figures.tax, figures.currency)}</td>
            </tr>
            <tr>
              <th scope="row" className={`${cellHead} font-medium`}>
                Due now
              </th>
              <td className={`${cellMoney} font-medium`}>{money(figures.dueNow, figures.currency)}</td>
            </tr>
            <tr>
              <th scope="row" className={cellHead}>
                Active from
              </th>
              <td className={cellMoney}>When paid</td>
            </tr>
            <tr>
              <th scope="row" className={cellHead}>
                Next invoice{monthly.nextInvoiceDate ? `, ${dayMonth(monthly.nextInvoiceDate)}` : ""}
              </th>
              <td className={cellMoney}>
                {money(monthly.nextInvoice, monthly.currency)}{" "}
                <span className="text-[var(--text-muted)]">from {money(monthly.currentTotal, monthly.currency)}</span>
              </td>
            </tr>
            <tr>
              <th scope="row" className={cellHead}>
                Each month from then
              </th>
              <td className={cellMoney}>{money(monthly.nextInvoice, monthly.currency)}</td>
            </tr>
          </tbody>
        </table>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-[var(--text-muted)]">Pay by</span>
          {data.payments.methods.map((option) => (
            <Button
              key={option}
              size="sm"
              variant={option === chosen ? "primary" : "default"}
              disabled={paying}
              onClick={() => setMethod(option)}
            >
              {option}
            </Button>
          ))}
        </div>

        {error ? <p className="text-sm text-[var(--text-danger)]">{error}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" busy={paying} onClick={() => void pay()}>
            Pay {money(figures.dueNow, figures.currency)}
          </Button>
          <p className="text-sm text-[var(--text-muted)]">
            Paid by hand, to your Corelith contact. {data.payments.guidance}
          </p>
        </div>
      </div>
    </div>
  );
}