"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Amt, BkApproval, BkBlock, BkFacts, BkPage, BkRecord, BkRecordHead, BkSectionHead, None, St, Worksheet, type BkStep, type BkTone, type WsColumn } from "@/components/books/ui";
import { BooksError, BooksLoading } from "@/components/books/books-state";
import {
  Button,
  ButtonGroup,
  ButtonLink,
  Drawer,
  DrawerSection,
  Field,
  Input,
  Person,
  Select,
} from "@/components/core";
import { PageChrome } from "@/components/layout/page-chrome";
import { PayslipPreviewModal } from "@/components/payroll/payslip-preview-modal";
import { PreCloseChecklistDrawer } from "@/components/payroll/runs/pre-close-checklist-drawer";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { shortDay } from "@/lib/books/format";

type Run = {
  id: string;
  runNumber: number;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "POSTED" | "REJECTED";
  notes: string | null;
  grossTotal: number | string;
  deductionsTotal: number | string;
  netTotal: number | string;
  submittedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  period: { id: string; periodKey: string; startDate?: string; endDate?: string };
  createdBy: { name: string } | null;
  submittedBy: { name: string } | null;
  approvedBy: { name: string } | null;
  fundingRequisitions?: Array<{
    id: string;
    requisitionNumber: string;
    status: string;
    totalAmount: number | string;
    requestedAt: string;
    approvedAt: string | null;
  }>;
  disbursementBatches?: Array<{
    id: string;
    code: string;
    status: string;
    method: string;
    totalAmount: number | string;
    itemCount: number;
    paidAt: string | null;
    createdAt: string;
  }>;
  adjustments?: Array<{
    id: string;
    amountDelta: number | string;
    reason: string;
    status: string;
    createdAt: string;
    employee?: { id: string; name: string; employeeId: string } | null;
  }>;
  lineItems: Array<{
    id: string;
    currency?: string;
    employee: { id: string; employeeId: string; name: string };
    baseAmount: number | string;
    variableAmount: number | string;
    allowancesTotal: number | string;
    deductionsTotal: number | string;
    netAmount: number | string;
  }>;
};

const STATUS: Record<Run["status"], { label: string; tone: BkTone }> = {
  DRAFT: { label: "Draft", tone: "draft" },
  SUBMITTED: { label: "Waiting for approval", tone: "warn" },
  APPROVED: { label: "Approved", tone: "info" },
  POSTED: { label: "Posted", tone: "done" },
  REJECTED: { label: "Rejected", tone: "bad" },
};

const num = (value: number | string) => Number(value);
const day = (value: string | null | undefined) => (value ? shortDay(value.slice(0, 10)) : undefined);

/** One payroll run: its totals, every employee's line, who approved it, and what comes next. */
export default function RunRecordPage() {
  const id = useParams<{ id: string }>()?.id;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [checkOpen, setCheckOpen] = React.useState(false);
  const [previewPayslipLine, setPreviewPayslipLine] = React.useState<{ id: string; name: string } | null>(null);
  const [rejecting, setRejecting] = React.useState(false);
  const [rejectNote, setRejectNote] = React.useState("");
  const [adjustmentOpen, setAdjustmentOpen] = React.useState(false);
  const [adjEmployeeId, setAdjEmployeeId] = React.useState("");
  const [adjAmount, setAdjAmount] = React.useState("");
  const [adjReason, setAdjReason] = React.useState("");

  const query = useQuery({ queryKey: ["payroll-run", id], queryFn: () => fetchJson<Run>(`/api/payroll/runs/${id}`), enabled: Boolean(id) });
  const run = query.data;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["payroll-run", id] });
    void queryClient.invalidateQueries({ queryKey: ["payroll-runs"] });
    void queryClient.invalidateQueries({ queryKey: ["payroll-periods"] });
  };
  const failed = (error: unknown) => toast({ title: getApiErrorMessage(error), variant: "destructive" });

  const submit = useMutation({
    mutationFn: () => fetchJson(`/api/payroll/runs/${id}/submit`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "Run submitted" });
      setCheckOpen(false);
      refresh();
    },
    onError: failed,
  });
  const approve = useMutation({
    mutationFn: () => fetchJson(`/api/payroll/runs/${id}/approve`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "Run approved" });
      refresh();
    },
    onError: failed,
  });
  const reject = useMutation({
    mutationFn: () => fetchJson(`/api/payroll/runs/${id}/reject`, { method: "POST", body: JSON.stringify({ note: rejectNote.trim() }) }),
    onSuccess: () => {
      toast({ title: "Run rejected" });
      setRejecting(false);
      setRejectNote("");
      refresh();
    },
    onError: failed,
  });

  const requestFunds = useMutation({
    mutationFn: () =>
      fetchJson<{ requisitionNumber?: string }>(`/api/payroll/runs/${id}/request-funds`, {
        method: "POST",
        body: JSON.stringify({ notes: `Funding request for Payroll Run #${run?.runNumber}` }),
      }),
    onSuccess: (data) => {
      toast({
        title: "Funding requested from Finance",
        description: `Requisition ${data?.requisitionNumber ?? ""} submitted in Books → Spending → Requisitions.`,
      });
      refresh();
    },
    onError: failed,
  });

  const addAdjustment = useMutation({
    mutationFn: () =>
      fetchJson(`/api/payroll/runs/${id}/adjustments`, {
        method: "POST",
        body: JSON.stringify({
          employeeId: adjEmployeeId || undefined,
          amountDelta: parseFloat(adjAmount),
          reason: adjReason.trim(),
        }),
      }),
    onSuccess: () => {
      toast({ title: "Adjustment applied to run" });
      setAdjustmentOpen(false);
      setAdjEmployeeId("");
      setAdjAmount("");
      setAdjReason("");
      refresh();
    },
    onError: failed,
  });

  if (query.isLoading) return <BooksLoading />;
  if (query.error || !run) return <BooksError what="The run" error={query.error} onRetry={() => void query.refetch()} />;

  const status = STATUS[run.status];
  const steps: BkStep[] = [
    { role: "Prepared", name: run.createdBy?.name ?? "System", note: day(run.createdAt), state: "done" },
    run.submittedAt
      ? { role: "Submitted", name: run.submittedBy?.name ?? "Someone", note: day(run.submittedAt), state: "done" }
      : { role: "Submits", name: "Not submitted", state: "now" },
    run.approvedAt
      ? { role: "Approved", name: run.approvedBy?.name ?? "Someone", note: day(run.approvedAt), state: "done" }
      : { role: "Approves", name: run.status === "REJECTED" ? "Rejected" : "Waiting", state: run.status === "REJECTED" ? "refused" : run.submittedAt ? "now" : "todo" },
  ];

  const primary =
    run.status === "DRAFT" || run.status === "REJECTED"
      ? { label: "Check and submit", icon: "check" as const, onClick: () => setCheckOpen(true) }
      : run.status === "SUBMITTED"
      ? { label: "Approve", icon: "check" as const, onClick: () => approve.mutate() }
      : undefined;

  const columns: Array<WsColumn<Run["lineItems"][number]>> = [
    {
      key: "name",
      head: "Employee",
      cell: (l) => (
        <Person name={l.employee.name} sub={l.employee.employeeId}>
          <Link href={`/people/${l.employee.id}`}>{l.employee.name}</Link>
        </Person>
      ),
    },
    {
      key: "base",
      head: "Basic",
      right: true,
      cell: (l) => <Amt value={num(l.baseAmount)} currency={l.currency || "USD"} />,
    },
    {
      key: "extra",
      head: "Extras",
      right: true,
      cell: (l) =>
        num(l.variableAmount) + num(l.allowancesTotal) > 0 ? (
          <Amt
            value={num(l.variableAmount) + num(l.allowancesTotal)}
            currency={l.currency || "USD"}
          />
        ) : (
          <None />
        ),
    },
    {
      key: "ded",
      head: "Deductions",
      right: true,
      cell: (l) => <Amt value={-num(l.deductionsTotal)} currency={l.currency || "USD"} />,
    },
    {
      key: "net",
      head: "Net",
      right: true,
      cell: (l) => <Amt value={num(l.netAmount)} currency={l.currency || "USD"} />,
    },
    {
      key: "slip",
      head: "",
      right: true,
      cell: (l) => (
        <Button
          size="sm"
          variant="quiet"
          icon="docs"
          onClick={() => setPreviewPayslipLine({ id: l.id, name: l.employee.name })}
        >
          Payslip
        </Button>
      ),
    },
  ];

  const fundingReq = run.fundingRequisitions?.[0];
  const batches = run.disbursementBatches ?? [];
  const allBatchesPaid = batches.length > 0 && batches.every((b) => b.status === "PAID");

  return (
    <>
      <PageChrome title={`Run ${run.runNumber}, ${run.period.periodKey}`} backHref="/payroll/runs" backLabel="Payroll" primary={primary} />

      <BkPage screen="run-record" scroll={false}>
        <BkRecord
          side={
            <>
              <BkBlock icon="done" title="Approval">
                <BkApproval steps={steps} />
                {run.status === "SUBMITTED" ? (
                  rejecting ? (
                    <Field label="Why is it rejected?">
                      <Input value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} autoFocus />
                      <ButtonGroup>
                        <Button variant="quiet" onClick={() => setRejecting(false)}>
                          Cancel
                        </Button>
                        <Button variant="danger" busy={reject.isPending} disabled={!rejectNote.trim()} onClick={() => reject.mutate()}>
                          Reject
                        </Button>
                      </ButtonGroup>
                    </Field>
                  ) : (
                    <Button variant="quiet" onClick={() => setRejecting(true)}>
                      Reject the run
                    </Button>
                  )
                ) : null}
              </BkBlock>

              <BkBlock icon="money" title="Finance funding">
                {fundingReq ? (
                  <ul className="k-hist">
                    <li>
                      <span />
                      <span>
                        <Link href={`/books/spending/requisitions/${fundingReq.id}`}>
                          <b className="mono">{fundingReq.requisitionNumber}</b>
                        </Link>{" "}
                        <span className="muted">
                          <Amt value={num(fundingReq.totalAmount)} currency="USD" />
                          {fundingReq.requestedAt ? ` · ${day(fundingReq.requestedAt)}` : ""}
                        </span>
                      </span>
                      <St tone={fundingReq.status === "APPROVED" || fundingReq.status === "PAID" ? "done" : "warn"}>
                        {fundingReq.status}
                      </St>
                    </li>
                  </ul>
                ) : run.status === "APPROVED" ? (
                  <>
                    <p className="muted">
                      Request funding from Finance (<Link href="/books/spending/requisitions">Books → Requisitions</Link>) before issuing disbursements.
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      busy={requestFunds.isPending}
                      onClick={() => requestFunds.mutate()}
                    >
                      Request funding
                    </Button>
                  </>
                ) : (
                  <p className="muted">Available once run is approved.</p>
                )}
              </BkBlock>

              <BkBlock icon="payments" title="Disbursements">
                {batches.length > 0 ? (
                  <ul className="k-hist">
                    {batches.map((b) => (
                      <li key={b.id}>
                        <span />
                        <span>
                          <Link href={`/payroll/disbursements/${b.id}`}>
                            <b className="mono">{b.code}</b>
                          </Link>{" "}
                          <span className="muted">
                            {b.method} · {b.itemCount} staff · <Amt value={num(b.totalAmount)} currency="USD" />
                          </span>
                        </span>
                        <St tone={b.status === "PAID" ? "done" : b.status === "APPROVED" ? "info" : "warn"}>
                          {b.status}
                        </St>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">No payout batches generated yet.</p>
                )}
                {run.status === "APPROVED" || run.status === "POSTED" ? (
                  <ButtonLink
                    href={`/payroll/disbursements?runId=${run.id}`}
                    variant={allBatchesPaid ? "quiet" : "primary"}
                    size="sm"
                  >
                    {batches.length > 0 ? "Create another batch" : "Pay employees"}
                  </ButtonLink>
                ) : null}
              </BkBlock>

              <BkBlock icon="list" title="Adjustments">
                {run.adjustments && run.adjustments.length > 0 ? (
                  <ul className="k-hist">
                    {run.adjustments.map((a) => (
                      <li key={a.id}>
                        <span />
                        <span>
                          <b>{a.employee ? a.employee.name : "Run-wide"}</b>{" "}
                          <span className="muted">{a.reason}</span>
                        </span>
                        <Amt value={num(a.amountDelta)} currency="USD" />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">No ad-hoc adjustments on this run.</p>
                )}
                {run.status === "DRAFT" ? (
                  <Button variant="quiet" size="sm" onClick={() => setAdjustmentOpen(true)}>
                    Add adjustment
                  </Button>
                ) : null}
              </BkBlock>

              {run.notes ? (
                <BkBlock icon="docs" title="Notes">
                  <p>{run.notes}</p>
                </BkBlock>
              ) : null}
            </>
          }
        >
          <BkRecordHead
            title={`Run ${run.runNumber}`}
            meta={[
              <St key="s" tone={status.tone}>
                {status.label}
              </St>,
              run.period.periodKey,
              run.period.startDate && run.period.endDate ? `${day(run.period.startDate)} to ${day(run.period.endDate)}` : "",
            ]}
            big={<Amt value={num(run.netTotal)} currency="USD" />}
            bigNote="net pay"
          />

          <BkFacts
            items={[
              { label: "Employees", value: run.lineItems.length, mono: true },
              { label: "Gross", value: <Amt value={num(run.grossTotal)} currency="USD" /> },
              { label: "Deductions", value: <Amt value={-num(run.deductionsTotal)} currency="USD" /> },
              { label: "Prepared by", value: run.createdBy?.name ?? "System" },
            ]}
          />

          <BkSectionHead title="Payslip lines" sum={run.lineItems.length} />
          <Worksheet label="pay lines" rows={run.lineItems} rowKey={(l) => l.id} columns={columns} empty="No lines in this run." />
        </BkRecord>
      </BkPage>

      <PreCloseChecklistDrawer runId={run.id} open={checkOpen} onOpenChange={setCheckOpen} onSubmit={() => submit.mutate()} isSubmitting={submit.isPending} />

      {/* QUICK ADJUSTMENT DRAWER */}
      <Drawer
        open={adjustmentOpen}
        onOpenChange={setAdjustmentOpen}
        title="Add adjustment"
        sub={`To Run #${run.runNumber}`}
        width={420}
        footer={
          <>
            <Button onClick={() => setAdjustmentOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              busy={addAdjustment.isPending}
              disabled={!adjAmount || !adjReason.trim()}
              onClick={() => addAdjustment.mutate()}
            >
              Save adjustment
            </Button>
          </>
        }
      >
        <DrawerSection title="Adjustment details">
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Field label="Employee (optional)" htmlFor="adj-emp">
              <Select id="adj-emp" value={adjEmployeeId} onChange={(e) => setAdjEmployeeId(e.target.value)}>
                <option value="">Run-wide (all employees)</option>
                {run.lineItems.map((l) => (
                  <option key={l.employee.id} value={l.employee.id}>
                    {l.employee.name} ({l.employee.employeeId})
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Amount delta (USD)" htmlFor="adj-amount">
              <Input
                id="adj-amount"
                type="number"
                step="0.01"
                placeholder="50.00 or -25.00"
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
              />
            </Field>

            <Field label="Reason" htmlFor="adj-reason">
              <Input
                id="adj-reason"
                placeholder="Performance bonus or uniform deduction"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
              />
            </Field>
          </div>
        </DrawerSection>
      </Drawer>
      {/* PAYSLIP PREVIEW MODAL */}
      <PayslipPreviewModal
        open={Boolean(previewPayslipLine)}
        onOpenChange={(open) => !open && setPreviewPayslipLine(null)}
        lineItemId={previewPayslipLine?.id || null}
        employeeName={previewPayslipLine?.name}
        periodKey={run.period.periodKey}
      />
    </>
  );
}
