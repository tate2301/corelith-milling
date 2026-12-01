"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { BillingPreferences } from "@/lib/preferences/api";
import { quoteForAdding, type PlansQuote } from "@/lib/platform/plans";
import { money } from "@/components/preferences/organization/billing-view";

import styles from "@/components/preferences/organization/organization.module.css";

const dayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

/** What the quote is for: one vertical the workspace does not have yet. */
export type QuoteSubject = { vertical: string; label: string };

const cellHead = "py-2 text-left font-normal text-[var(--text-strong)]";
const cellMoney = "py-2 text-right font-mono tabular-nums";

/**
 * The quote itself (WK-checkout): the two figures that change — the monthly
 * bill, and the invoice that is next — plus how the workspace pays. Nothing
 * is charged and no vertical is switched on here: adding is arranged with the
 * Corelith contact, and the new price applies from the next payment.
 */
export function PlansQuoteBody({
  quote,
  subject,
  payments,
}: {
  quote: PlansQuote;
  subject: QuoteSubject;
  payments: BillingPreferences["payments"];
}) {
  return (
    <>
      <table className="w-full border-y border-[var(--border)] text-sm">
        <caption className="sr-only">What adding {subject.label} costs</caption>
        <tbody className="divide-y divide-[var(--border)]">
          <tr>
            <th scope="row" className={cellHead}>
              {subject.label}
            </th>
            <td className={cellMoney}>
              {money(quote.monthly, quote.currency)} <span className="text-[var(--text-muted)]">a month</span>
            </td>
          </tr>
          <tr>
            <th scope="row" className={cellHead}>
              The next invoice{quote.nextInvoiceDate ? `, ${dayMonth(quote.nextInvoiceDate)}` : ""}
            </th>
            <td className={cellMoney}>
              {money(quote.nextInvoice, quote.currency)}{" "}
              <span className="text-[var(--text-muted)]">from {money(quote.currentTotal, quote.currency)}</span>
            </td>
          </tr>
          <tr>
            <th scope="row" className={cellHead}>
              Each month from then
            </th>
            <td className={cellMoney}>{money(quote.nextInvoice, quote.currency)}</td>
          </tr>
        </tbody>
      </table>
      <p className="text-sm text-[var(--text-body)]">
        Paid by {payments.methods.join(" or ")}. {payments.guidance}
      </p>
      <p className="text-sm text-[var(--text-muted)]">
        To add it, ask your Corelith contact. The new price applies from the next payment.
      </p>
    </>
  );
}

/**
 * Add's quote, as Discover opens it: the same review the Checkout tab shows,
 * over the list it came from, without leaving the page (WK-checkout).
 */
export function QuoteDialog({
  open,
  onOpenChange,
  subject,
  charges,
  nextInvoiceDate,
  payments,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject: QuoteSubject;
  charges: BillingPreferences["charges"];
  nextInvoiceDate?: string | null;
  payments: BillingPreferences["payments"];
}) {
  const quote = quoteForAdding({ charges, nextInvoiceDate });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className={styles.dialogTitle}>Add {subject.label}</DialogTitle>
          <DialogDescription>What the bill becomes. Nothing is charged here.</DialogDescription>
        </DialogHeader>
        <div className={`${styles.dialogBody} space-y-4`}>
          <PlansQuoteBody quote={quote} subject={subject} payments={payments} />
        </div>
      </DialogContent>
    </Dialog>
  );
}