"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Amt, BkApproval, BkBlock, BkFacts, BkPage, BkRecord, BkRecordHead, None, St, Worksheet, type BkStep, type BkTone, type WsColumn } from "@/components/books/ui";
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
    { key: "name", head: "Employee", cell: (l) => <Person name={l.employee.name} sub={l.employee.employeeId}><Link href={`/people/${l.employee.id}`}>{l.employee.name}</Link></Person> },
    { key: "base", head: "Basic", right: true, cell: (l) => <Amt value={num(l.baseAmount)} currency={null} /> },
    { key: "extra", head: "Extras", right: true, cell: (l) => (num(l.variableAmount) + num(l.allowancesTotal) > 0 ? <Amt value={num(l.variableAmount) + num(l.allowancesTotal)} currency={null} /> : <None />) },
    { key: "ded", head: "Deductions", right: true, cell: (l) => <Amt value={-num(l.deductionsTotal)} currency={null} /> },
    { key: "net", head: "Net", right: true, cell: (l) => <Amt value={num(l.netAmount)} currency="USD" /> },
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
  const isFunded = fundingReq && (fundingReq.status === "APPROVED" || fundingReq.status === "PAID");
  const isFundingRequested = fundingReq && (fundingReq.status === "SUBMITTED" || fundingReq.status === "PENDING");
  const batches = run.disbursementBatches ?? [];
  const allBatchesPaid = batches.length > 0 && batches.every((b) => b.status === "PAID");
  const anyBatchCreated = batches.length > 0;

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
                <p className="text-xs text-muted-foreground">
                  Request funding from Finance (<Link href="/books/spending/requisitions" className="underline">Books → Requisitions</Link>) before issuing disbursements.
                </p>
                {fundingReq ? (
                  <div className="mt-2 space-y-1.5 rounded border bg-muted/20 p-2 text-xs">
                    <div className="flex items-center justify-between font-medium">
                      <Link href={`/books/spending/requisitions/${fundingReq.id}`} className="text-primary underline">
                        {fundingReq.requisitionNumber}
                      </Link>
                      <St tone={fundingReq.status === "APPROVED" || fundingReq.status === "PAID" ? "done" : "warn"}>
                        {fundingReq.status}
                      </St>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Requested amount</span>
                      <Amt value={num(fundingReq.totalAmount)} currency="USD" />
                    </div>
                    {fundingReq.requestedAt ? (
                      <div className="text-[11px] text-muted-foreground">
                        Submitted {day(fundingReq.requestedAt)}
                      </div>
                    ) : null}
                  </div>
                ) : run.status === "APPROVED" ? (
                  <div className="mt-3">
                    <Button
                      variant="primary"
                      size="sm"
                      busy={requestFunds.isPending}
                      onClick={() => requestFunds.mutate()}
                    >
                      Request funding from Finance
                    </Button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Available once run is approved.
                  </p>
                )}
              </BkBlock>

              <BkBlock icon="payments" title="Disbursements">
                {batches.length > 0 ? (
                  <div className="space-y-2">
                    {batches.map((b) => (
                      <div key={b.id} className="rounded border bg-muted/20 p-2 text-xs">
                        <div className="flex items-center justify-between font-medium">
                          <Link href={`/payroll/disbursements/${b.id}`} className="text-primary underline">
                            {b.code}
                          </Link>
                          <St tone={b.status === "PAID" ? "done" : b.status === "APPROVED" ? "info" : "warn"}>
                            {b.status}
                          </St>
                        </div>
                        <div className="mt-1 flex justify-between text-muted-foreground">
                          <span>{b.method} • {b.itemCount} staff</span>
                          <Amt value={num(b.totalAmount)} currency="USD" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No payout batches generated yet.</p>
                )}
                {run.status === "APPROVED" || run.status === "POSTED" ? (
                  <div className="mt-3">
                    <ButtonLink
                      href={`/payroll/disbursements?runId=${run.id}`}
                      variant={allBatchesPaid ? "quiet" : "primary"}
                      size="sm"
                    >
                      {batches.length > 0 ? "Create another batch" : "Pay employees"}
                    </ButtonLink>
                  </div>
                ) : null}
              </BkBlock>

              <BkBlock icon="list" title="Adjustments">
                {run.adjustments && run.adjustments.length > 0 ? (
                  <div className="space-y-1.5 text-sm">
                    {run.adjustments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between rounded border p-1.5">
                        <div>
                          <div className="font-medium">{a.employee ? a.employee.name : "Run-wide"}</div>
                          <div className="text-sm text-muted-foreground">{a.reason}</div>
                        </div>
                        <Amt value={num(a.amountDelta)} currency="USD" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No ad-hoc adjustments on this run.</p>
                )}
                {run.status === "DRAFT" ? (
                  <div className="mt-2">
                    <Button variant="quiet" size="sm" onClick={() => setAdjustmentOpen(true)}>
                      Add adjustment
                    </Button>
                  </div>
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

          {/* 4-STAGE PIPELINE BANNER */}
          <div className="mb-4 grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border bg-muted/30 p-3 text-xs">
            <div className="flex items-center gap-2">
              <div className="flex size-5 items-center justify-center rounded-full bg-emerald-500 text-[10px] text-white font-semibold">✓</div>
              <div>
                <div className="font-medium">1. Calculation</div>
                <div className="text-muted-foreground">{run.status === "DRAFT" ? "Draft in progress" : "Calculated"}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className={`flex size-5 items-center justify-center rounded-full text-[10px] font-semibold ${run.status === "APPROVED" || run.status === "POSTED" ? "bg-emerald-500 text-white" : run.status === "SUBMITTED" ? "bg-amber-500 text-white" : "bg-muted text-muted-foreground"}`}>
                {run.status === "APPROVED" || run.status === "POSTED" ? "✓" : "2"}
              </div>
              <div>
                <div className="font-medium">2. HR Approval</div>
                <div className="text-muted-foreground">{status.label}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className={`flex size-5 items-center justify-center rounded-full text-[10px] font-semibold ${isFunded ? "bg-emerald-500 text-white" : isFundingRequested ? "bg-amber-500 text-white" : "bg-muted text-muted-foreground"}`}>
                {isFunded ? "✓" : "3"}
              </div>
              <div>
                <div className="font-medium">3. Finance Funding</div>
                <div className="text-muted-foreground">
                  {isFunded ? "Approved in Books" : isFundingRequested ? "Awaiting approval" : "Not requested"}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className={`flex size-5 items-center justify-center rounded-full text-[10px] font-semibold ${allBatchesPaid ? "bg-emerald-500 text-white" : anyBatchCreated ? "bg-sky-500 text-white" : "bg-muted text-muted-foreground"}`}>
                {allBatchesPaid ? "✓" : "4"}
              </div>
              <div>
                <div className="font-medium">4. Disbursement</div>
                <div className="text-muted-foreground">
                  {allBatchesPaid ? "Paid out" : anyBatchCreated ? `${batches.length} batch active` : "Pending"}
                </div>
              </div>
            </div>
          </div>

          <BkFacts
            items={[
              { label: "Employees", value: run.lineItems.length, mono: true },
              { label: "Gross", value: <Amt value={num(run.grossTotal)} currency="USD" /> },
              { label: "Deductions", value: <Amt value={-num(run.deductionsTotal)} currency="USD" /> },
              { label: "Prepared by", value: run.createdBy?.name ?? "System" },
            ]}
          />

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
              placeholder="e.g. 50.00 or -25.00"
              value={adjAmount}
              onChange={(e) => setAdjAmount(e.target.value)}
            />
          </Field>

          <Field label="Reason" htmlFor="adj-reason">
            <Input
              id="adj-reason"
              placeholder="e.g. Performance bonus or uniform deduction"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
            />
          </Field>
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
