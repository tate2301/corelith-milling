"use client";

import { useState } from "react";
import Link from "next/link";

import { Button, ButtonLink, Kit, Pill, type PillTone } from "@/components/core";
import { MenuButton } from "@/components/core/menu";
import { ClientDate } from "@/components/ui/client-date";
import type { SupplierProfileItem } from "@/lib/books/crm-document-bridge";
import { Check, ChevronRight, Eye, FileText, Payments, Receipt, X, type LucideIcon } from "@/lib/icons";
import { SlidingSegments } from "@/components/records/sliding-segments";
import { TabEmpty, TabHeading } from "@/components/records/tab-page";
import { cn } from "@/lib/utils";

import type { CanonicalUiStatus } from "@/lib/ui/status-map";

import { useDocumentActions } from "./document-actions";
import type { DocumentBuilderSheet } from "./document-builder-sheet";
import {
  DOCUMENT_KIND_LABELS,
  documentHref,
  documentNumber,
  documentStatus,
  formatMoney,
  invoiceOutstanding,
  type LeadDocument,
} from "./document-types";

function toPillTone(status: CanonicalUiStatus): PillTone {
  switch (status) {
    case "passing":
      return "ok";
    case "in_progress":
      return "warn";
    case "failing":
      return "bad";
    case "in_review":
      return "info";
    default:
      return "plain";
  }
}

const SUPPLIER_TONE: Record<string, PillTone> = {
  DRAFT: "plain",
  Draft: "plain",
  TO_APPROVE: "warn",
  "To approve": "warn",
  APPROVED: "info",
  Approved: "info",
  SENT: "info",
  PARTIAL: "info",
  "Part paid": "info",
  "To pay": "info",
  Overdue: "warn",
  RECEIVED: "ok",
  PAID: "ok",
  Paid: "ok",
  CLOSED: "ok",
  VOIDED: "plain",
  Void: "plain",
  CANCELLED: "plain",
};

/**
 * What the customer did with it, and what they said.
 */
export function ApprovalFeedback({ approval }: { approval: LeadDocument["approval"] }) {
  if (!approval) return null;

  const declined = approval.status === "DECLINED";
  const approved = approval.status === "APPROVED";
  const who = approval.responderName?.trim();

  if (!approval.respondedAt) {
    return (
      <p className="mt-1 flex items-center gap-1.5 text-sm text-[var(--color-muted)]">
        <Eye className="size-3.5 shrink-0" aria-hidden="true" />
        {approval.firstViewedAt ? (
          <>
            Opened <ClientDate value={approval.firstViewedAt} />, no answer yet
          </>
        ) : (
          "Sent, not opened yet"
        )}
      </p>
    );
  }

  return (
    <div
      className={cn(
        "mt-1.5 border-l-2 pl-2.5 text-sm",
        declined ? "border-[var(--color-danger)]" : "border-[var(--color-success)]",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-1.5 font-medium",
          declined ? "text-[var(--color-danger)]" : "text-[var(--color-success)]",
        )}
      >
        {declined ? (
          <X className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        {who ? `${who} ` : ""}
        {declined ? "declined" : approved ? "accepted" : "responded"} this{" "}
        <ClientDate value={approval.respondedAt} />
      </p>
      {approval.responseNote?.trim() ? (
        <p className="mt-0.5 whitespace-pre-wrap text-[var(--color-ink-2)]">
          “{approval.responseNote.trim()}”
        </p>
      ) : null}
    </div>
  );
}

const DOC_ICON: Record<LeadDocument["type"], LucideIcon> = {
  QUOTATION: FileText,
  INVOICE: Receipt,
  RECEIPT: Payments,
};

type DocChange = { who: string | null; what: string; at: string };

/**
 * What has happened to one document, newest first, from what the record
 * already knows about it: raised, opened by the customer, answered, paid.
 */
export function documentChanges(doc: LeadDocument): DocChange[] {
  const kind = DOCUMENT_KIND_LABELS[doc.type].toLowerCase();
  const changes: DocChange[] = [{ who: null, what: `The ${kind} was raised`, at: doc.createdAt }];
  if (doc.approval?.firstViewedAt) {
    changes.push({ who: null, what: `The customer opened the ${kind}`, at: doc.approval.firstViewedAt });
  }
  if (doc.approval?.respondedAt) {
    const answer =
      doc.approval.status === "DECLINED" ? "declined" : doc.approval.status === "APPROVED" ? "accepted" : "answered";
    changes.push({
      who: doc.approval.responderName?.trim() || "The customer",
      what: `${answer} the ${kind}`,
      at: doc.approval.respondedAt,
    });
  }
  if (doc.receipt?.receivedAt) {
    changes.push({ who: null, what: `Paid by ${doc.receipt.method.toLowerCase()}`, at: doc.receipt.receivedAt });
  }
  return changes.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

type DocFilter = "all" | LeadDocument["type"];

/** One document, and the changes it opens to. */
function DocumentRow({
  doc,
  actions,
}: {
  doc: LeadDocument;
  actions: ReturnType<typeof useDocumentActions>;
}) {
  const [open, setOpen] = useState(false);
  const status = documentStatus(doc);
  const pdfUrl = `/api/v2/crm/documents/${doc.id}/pdf`;
  const changes = documentChanges(doc);
  const latest = changes[0];
  const Icon = DOC_ICON[doc.type];
  const number = documentNumber(doc);

  return (
    <>
      <tr>
        <td style={{ width: 32 }}>
          <button
            type="button"
            className="rec-tt-xbtn"
            aria-expanded={open}
            aria-label={`Show changes to ${number}`}
            onClick={() => setOpen(!open)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </td>
        <td>
          <span className="rec-cellid">
            <Icon aria-hidden="true" />
            <span className="rec-cellid-t">
              <Link className="font-mono" href={documentHref(doc)}>
                {number}
                {doc.version > 1 ? ` v${doc.version}` : ""}
              </Link>
              <span className="sub">
                {DOCUMENT_KIND_LABELS[doc.type]} · <ClientDate value={doc.createdAt} mode="date" />
              </span>
            </span>
          </span>
        </td>
        <td className="is-wide">
          {latest ? (
            <span className="rec-cellid-t">
              <span>
                {latest.who ? <b>{latest.who} </b> : null}
                {latest.what}
              </span>
              <span className="sub font-mono">
                <ClientDate value={latest.at} />
              </span>
            </span>
          ) : null}
        </td>
        <td>
          <Pill tone={toPillTone(status.status)}>{status.label}</Pill>
        </td>
        <td className="is-num">{formatMoney(doc.amount, doc.currency)}</td>
        <td className="rec-tt-acts">
          <span>
            <ButtonLink
              variant="quiet"
              size="sm"
              iconOnly
              icon="eye"
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Preview ${number}`}
              title="Preview"
            />
            <ButtonLink
              variant="quiet"
              size="sm"
              iconOnly
              icon="export"
              href={`${pdfUrl}?download=1`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Download ${number}`}
              title="Download"
            />
            <MenuButton
              variant="quiet"
              size="sm"
              iconOnly
              icon="more"
              iconEnd={undefined}
              align="end"
              label={`Actions for ${number}`}
              aria-label={`Actions for ${number}`}
              items={actions.menuEntriesFor(doc)}
            />
          </span>
        </td>
      </tr>
      <tr className={cn("rec-tt-x", open && "is-open")}>
        <td colSpan={6}>
          <div className={cn("rec-chg", open && "is-open")} inert={!open}>
            <div>
              <div>
                <ol className="rec-hch">
                  {changes.map((change, index) => (
                    <li key={index}>
                      <span>
                        {change.who ? <b>{change.who} </b> : null}
                        {change.what}
                      </span>
                      <time>
                        <ClientDate value={change.at} />
                      </time>
                    </li>
                  ))}
                </ol>
                <ApprovalFeedback approval={doc.approval} />
              </div>
            </div>
          </div>
        </td>
      </tr>
    </>
  );
}

export function DocumentList({
  basePath,
  currency,
  documents,
  canCreate,
  prefillLines,
  onPrefillConsumed,
  heading = "Money",
  booksHref,
  supplierItems = [],
}: {
  /** The record's API base, e.g. /api/v2/crm/deals/<id> or /api/books/crm/<id>. */
  basePath: string;
  currency: string;
  documents: LeadDocument[];
  canCreate: boolean;
  prefillLines?: Parameters<typeof DocumentBuilderSheet>[0]["prefillLines"];
  onPrefillConsumed?: () => void;
  heading?: string;
  booksHref?: string | null;
  supplierItems?: SupplierProfileItem[];
}) {
  const actions = useDocumentActions({ basePath, currency, prefillLines, onPrefillConsumed });
  const [filter, setFilter] = useState<DocFilter>("all");

  const quotes = documents.filter((d) => d.type === "QUOTATION");
  const invoices = documents.filter((d) => d.type === "INVOICE" && d.invoice?.status !== "VOIDED");
  const receipts = documents.filter((d) => d.type === "RECEIPT" && !d.receipt?.voidedAt);

  const latestQuote = quotes[0] ?? null;
  const latestInvoice = invoices[0] ?? null;
  const openInvoice = invoices.find((d) => d.invoice && invoiceOutstanding(d.invoice) > 0.005) ?? null;

  const totalQuoted = latestQuote ? latestQuote.amount : 0;
  const totalInvoiced = invoices.reduce((sum, d) => sum + d.amount, 0);
  const totalPaid = receipts.reduce((sum, d) => sum + d.amount, 0);
  const totalOutstanding = invoices.reduce((sum, d) => sum + (d.invoice ? invoiceOutstanding(d.invoice) : 0), 0);
  const settled = totalOutstanding <= 0.005 && totalInvoiced > 0.005;

  const quoteState = latestQuote ? documentStatus(latestQuote) : null;
  const invoiceState = latestInvoice ? documentStatus(latestInvoice) : null;
  const booksLink = booksHref ?? (latestInvoice ? documentHref(latestInvoice) : latestQuote ? documentHref(latestQuote) : null);
  const shown = filter === "all" ? documents : documents.filter((doc) => doc.type === filter);

  return (
    <Kit className="sc-bk-a">
      <TabHeading
        title={heading}
        actions={
          <>
            {canCreate ? (
              <>
                <Button size="sm" icon="plus" onClick={() => actions.create("quotation")}>
                  New quote
                </Button>
                <Button size="sm" icon="plus" onClick={() => actions.create("invoice")}>
                  New invoice
                </Button>
                {openInvoice ? (
                  <Button size="sm" variant="primary" icon="payments" onClick={() => actions.openPayment(openInvoice)}>
                    Record payment
                  </Button>
                ) : null}
              </>
            ) : null}
            {booksLink ? (
              <ButtonLink size="sm" variant="quiet" icon="arrow" href={booksLink}>
                Open in Books
              </ButtonLink>
            ) : null}
          </>
        }
      />

      {!canCreate && documents.length === 0 ? (
        <p className="mb-4 text-sm text-[var(--color-ink-3)]">
          Give this record somebody to bill — a contact name or a company — before quoting or invoicing.
        </p>
      ) : null}

      <table className="rec-tt" aria-label="Summary">
        <thead>
          <tr>
            <th>Item</th>
            <th>Reference</th>
            <th>State</th>
            <th className="is-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="font-semibold">Quoted</td>
            <td>
              {latestQuote ? (
                <>
                  <Link className="rec-lk font-mono" href={documentHref(latestQuote)}>
                    {documentNumber(latestQuote)}
                  </Link>
                  {quotes.length > 1 ? <span className="is-muted"> · {quotes.length} quotes</span> : null}
                </>
              ) : (
                <span className="is-muted">No quote yet</span>
              )}
            </td>
            <td>
              {quoteState ? (
                <Pill tone={toPillTone(quoteState.status)}>{quoteState.label}</Pill>
              ) : (
                <Pill tone="plain">None</Pill>
              )}
            </td>
            <td className="is-num">
              {latestQuote ? formatMoney(totalQuoted, latestQuote.currency) : formatMoney(0, currency)}
            </td>
          </tr>
          <tr>
            <td className="font-semibold">Invoiced</td>
            <td>
              {latestInvoice ? (
                <>
                  <Link className="rec-lk font-mono" href={documentHref(latestInvoice)}>
                    {documentNumber(latestInvoice)}
                  </Link>
                  {invoices.length > 1 ? <span className="is-muted"> · {invoices.length} invoices</span> : null}
                </>
              ) : (
                <span className="is-muted">No invoice yet</span>
              )}
            </td>
            <td>
              {invoiceState ? (
                <Pill tone={toPillTone(invoiceState.status)}>{invoiceState.label}</Pill>
              ) : (
                <Pill tone="plain">None</Pill>
              )}
            </td>
            <td className="is-num">{formatMoney(totalInvoiced, latestInvoice?.currency ?? currency)}</td>
          </tr>
          <tr>
            <td className="font-semibold">Paid</td>
            <td>
              {receipts.length > 0 ? (
                <>
                  <Link className="rec-lk font-mono" href={documentHref(receipts[0])}>
                    {documentNumber(receipts[0])}
                  </Link>
                  {receipts.length > 1 ? <span className="is-muted"> · {receipts.length} receipts</span> : null}
                </>
              ) : (
                <span className="is-muted">No payments recorded</span>
              )}
            </td>
            <td>
              {totalPaid > 0.005 ? (
                <Pill tone={settled ? "ok" : "info"}>{settled ? "Settled" : "Part paid"}</Pill>
              ) : (
                <Pill tone="plain">Unpaid</Pill>
              )}
            </td>
            <td className="is-num">{formatMoney(totalPaid, receipts[0]?.currency ?? currency)}</td>
          </tr>
          <tr className="is-total">
            <td>Outstanding</td>
            <td className="font-normal">
              {openInvoice ? (
                <span>
                  Balance on <span className="font-mono">{documentNumber(openInvoice)}</span>
                </span>
              ) : (
                <span className="is-muted">Nothing owed</span>
              )}
            </td>
            <td>
              {totalOutstanding > 0.005 ? <Pill tone="warn">Owing</Pill> : <Pill tone="ok">Settled</Pill>}
            </td>
            <td className={cn("is-num", totalOutstanding > 0.005 && "is-warn")}>
              {formatMoney(totalOutstanding, openInvoice?.currency ?? currency)}
            </td>
          </tr>
        </tbody>
      </table>

      <TabHeading
        level={2}
        title="Quotes, invoices and receipts"
        count={documents.length}
        actions={
          documents.length > 0 ? (
            <SlidingSegments
              ariaLabel="Show"
              value={filter}
              onValueChange={setFilter}
              options={[
                { value: "all", label: "All", count: documents.length },
                { value: "QUOTATION", label: "Quotes", count: quotes.length },
                { value: "INVOICE", label: "Invoices", count: documents.filter((d) => d.type === "INVOICE").length },
                { value: "RECEIPT", label: "Receipts", count: documents.filter((d) => d.type === "RECEIPT").length },
              ]}
            />
          ) : null
        }
      />

      {documents.length === 0 ? (
        <TabEmpty
          icon={<FileText />}
          title="No quotes, invoices or receipts yet"
          action={
            canCreate ? (
              <Button size="sm" icon="plus" onClick={() => actions.create("quotation")}>
                New quote
              </Button>
            ) : null
          }
        />
      ) : shown.length === 0 ? (
        <TabEmpty icon={<FileText />} title="None of this kind yet" />
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="rec-tt" aria-label="Quotes, invoices and receipts">
            <thead>
              <tr>
                <th aria-label="Open" />
                <th>Document</th>
                <th className="is-wide">Latest change</th>
                <th>State</th>
                <th className="is-num">Amount</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {shown.map((doc) => (
                <DocumentRow key={doc.id} doc={doc} actions={actions} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Supplier bills, orders and payments, when this profile also supplies us. */}
      {supplierItems.length > 0 ? (
        <>
          <TabHeading level={2} title="Supplier bills, orders and payments" count={supplierItems.length} />
          <div style={{ overflowX: "auto" }}>
            <table className="rec-tt" aria-label="Supplier bills, orders and payments">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Kind</th>
                  <th>Date</th>
                  <th className="is-wide">Details</th>
                  <th>State</th>
                  <th className="is-num">Amount</th>
                  <th className="is-num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {supplierItems.map((item) => (
                  <tr key={`${item.kind}-${item.id}`}>
                    <td>
                      <Link className="rec-lk font-mono" href={item.href}>
                        {item.number}
                      </Link>
                    </td>
                    <td className="is-muted">
                      {item.kind === "BILL"
                        ? "Bill"
                        : item.kind === "PURCHASE_ORDER"
                          ? "Purchase order"
                          : "Supplier payment"}
                    </td>
                    <td className="is-mono">
                      <ClientDate value={item.date} mode="date" />
                    </td>
                    <td className="is-muted is-wide truncate">{item.detail ?? "—"}</td>
                    <td>
                      <Pill tone={SUPPLIER_TONE[item.status] ?? "plain"}>{item.status}</Pill>
                    </td>
                    <td className="is-num">{formatMoney(item.amount, item.currency)}</td>
                    <td className="is-num">
                      {item.balance !== null && item.balance > 0.005 ? (
                        formatMoney(item.balance, item.currency)
                      ) : (
                        <span className="is-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {actions.surfaces}
    </Kit>
  );
}
