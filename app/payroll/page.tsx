"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import {
  Amt,
  BkEmpty,
  BkFacts,
  BkFinding,
  BkNeedsRow,
  BkPage,
  BkSectionHead,
  St,
  Worksheet,
  type BkTone,
  type WsColumn,
} from "@/components/books/ui";
import { BooksError, BooksLoading } from "@/components/books/books-state";
import { Button, ButtonLink, Person } from "@/components/core";
import { PageChrome } from "@/components/layout/page-chrome";
import { fetchJson } from "@/lib/api-client";
import { shortDay } from "@/lib/books/format";

type OverviewRun = {
  id: string;
  runNumber: number;
  periodId: string;
  periodKey: string;
  status: string;
  employeeCount: number;
  usdNet: number;
  zwgNet: number;
  preparedBy: string;
  createdAt: string;
  funded: boolean;
  paidBatches: number;
};

type PayrollOverviewData = {
  currentMonthKey: string;
  activePeriod: {
    id: string;
    periodKey: string;
    cycle: string;
    status: string;
    dueDate: string | null;
  } | null;
  activeStaffCount: number;
  projected: { usd: number; zwg: number };
  needs: {
    missingSalaryCount: number;
    missingPayoutCount: number;
    runsAwaitingActionCount: number;
    runsNeedingFundingCount: number;
    runsNeedingFundingId: string | null;
    pendingBatchesCount: number;
    pendingBatchesTotal: number;
    openPeriodsCount: number;
  };
  recentRuns: OverviewRun[];
};

const RUN_STATUS: Record<string, { label: string; tone: BkTone }> = {
  DRAFT: { label: "Draft", tone: "draft" },
  SUBMITTED: { label: "Waiting approval", tone: "warn" },
  APPROVED: { label: "Approved", tone: "info" },
  POSTED: { label: "Posted", tone: "done" },
  REJECTED: { label: "Rejected", tone: "bad" },
};

export default function PayrollOverviewPage() {
  const router = useRouter();
  const query = useQuery({
    queryKey: ["payroll", "overview"],
    queryFn: () => fetchJson<PayrollOverviewData>("/api/payroll/overview"),
  });

  const data = query.data;
  const openRunSheet = () => {
    const periodParam = data?.activePeriod?.id ? `&period=${data.activePeriod.id}` : "";
    router.push(`/payroll?sheet=payroll-run-new${periodParam}`);
  };

  const columns: Array<WsColumn<OverviewRun>> = [
    { key: "run", head: "Run", cell: (r) => `Run ${r.runNumber} · ${r.periodKey}` },
    { key: "staff", head: "Staff", right: true, className: "mono", cell: (r) => r.employeeCount },
    {
      key: "usd",
      head: "USD net",
      right: true,
      cell: (r) => (r.usdNet > 0 ? <Amt value={r.usdNet} currency="USD" /> : <span className="muted">—</span>),
    },
    {
      key: "zwg",
      head: "ZiG net",
      right: true,
      cell: (r) => (r.zwgNet > 0 ? <Amt value={r.zwgNet} currency="ZWG" /> : <span className="muted">—</span>),
    },
    {
      key: "prepared",
      head: "Prepared by",
      cell: (r) => <Person name={r.preparedBy} />,
    },
    {
      key: "created",
      head: "Created",
      className: "muted mono",
      cell: (r) => shortDay(r.createdAt.slice(0, 10)),
    },
    {
      key: "status",
      head: "Status",
      cell: (r) => {
        const s = RUN_STATUS[r.status] ?? { label: r.status, tone: "draft" as BkTone };
        return <St tone={s.tone}>{s.label}</St>;
      },
    },
  ];

  const projectedText = React.useMemo(() => {
    if (!data) return "";
    const parts: string[] = [];
    if (data.projected.usd > 0 || data.projected.zwg === 0) {
      parts.push(`US$${data.projected.usd.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    }
    if (data.projected.zwg > 0) {
      parts.push(`ZiG ${data.projected.zwg.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    }
    return parts.join(" + ");
  }, [data]);

  return (
    <>
      <PageChrome
        title="Payroll"
        primary={{
          label: "Pay people for this month",
          icon: "check",
          shortcut: "N",
          onClick: openRunSheet,
        }}
      >
        <ButtonLink variant="quiet" size="sm" icon="gear" href="/management/payroll/settings">
          Payroll settings
        </ButtonLink>
      </PageChrome>

      <BkPage screen="x-payroll">
        {query.isLoading ? (
          <BooksLoading />
        ) : query.isError || !data ? (
          <BooksError what="Payroll overview" error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <>
            <BkFinding
              fact={`Projected monthly payroll is ${projectedText} for ${data.activeStaffCount} active ${data.activeStaffCount === 1 ? "person" : "people"}.`}
              rest={
                data.activePeriod
                  ? `Active period: ${data.activePeriod.periodKey}${data.activePeriod.dueDate ? ` · due ${shortDay(data.activePeriod.dueDate.slice(0, 10))}` : ""}.`
                  : "No open period yet — add periods to start a run."
              }
            />

            <BkFacts
              items={[
                { label: "Projected USD / mo", value: <Amt value={data.projected.usd} currency="USD" />, mono: true },
                { label: "Projected ZiG / mo", value: <Amt value={data.projected.zwg} currency="ZWG" />, mono: true },
                { label: "Active staff", value: String(data.activeStaffCount), mono: true },
                { label: "Open periods", value: String(data.needs.openPeriodsCount), mono: true },
              ]}
            />

            <BkSectionHead title="Needs you" />
            <div>
              {data.needs.missingSalaryCount > 0 ? (
                <BkNeedsRow
                  icon="warn"
                  tone="warn"
                  label="Active staff with no salary set"
                  count={data.needs.missingSalaryCount}
                  href="/payroll/compensation?tab=unassigned"
                />
              ) : null}
              {data.needs.missingPayoutCount > 0 ? (
                <BkNeedsRow
                  icon="warn"
                  tone="warn"
                  label="Active staff missing bank or mobile money details"
                  count={data.needs.missingPayoutCount}
                  href="/people?tab=incomplete"
                />
              ) : null}
              {data.needs.runsAwaitingActionCount > 0 ? (
                <BkNeedsRow
                  icon="clock"
                  tone="warn"
                  label="Payroll runs to submit or approve"
                  count={data.needs.runsAwaitingActionCount}
                  href="/payroll/runs?tab=pending"
                />
              ) : null}
              {data.needs.runsNeedingFundingCount > 0 ? (
                <BkNeedsRow
                  icon="money"
                  label="Approved runs awaiting Finance funding requisition"
                  count={data.needs.runsNeedingFundingCount}
                  href={data.needs.runsNeedingFundingId ? `/payroll/runs/${data.needs.runsNeedingFundingId}` : "/payroll/runs?tab=approved"}
                />
              ) : null}
              {data.needs.pendingBatchesCount > 0 ? (
                <BkNeedsRow
                  icon="send"
                  label="Payout batches ready to disburse"
                  amount={<Amt value={data.needs.pendingBatchesTotal} currency="USD" />}
                  count={data.needs.pendingBatchesCount}
                  href="/payroll/disbursements"
                />
              ) : null}
              <BkNeedsRow
                icon="done"
                label="Statutory returns and ZIMRA P2"
                count={0}
                href="/payroll/statutory/returns"
              />
            </div>

            <BkSectionHead
              title="Recent pay runs"
              sum={`${data.recentRuns.length} ${data.recentRuns.length === 1 ? "run" : "runs"}`}
            >
              <ButtonLink variant="quiet" size="sm" href="/payroll/runs">
                All runs
              </ButtonLink>
              <ButtonLink variant="quiet" size="sm" href="/payroll/periods">
                Periods
              </ButtonLink>
            </BkSectionHead>
            <Worksheet
              label="recent payroll runs"
              rows={data.recentRuns}
              rowKey={(r) => r.id}
              columns={columns}
              openHref={(r) => `/payroll/runs/${r.id}`}
              empty={
                <BkEmpty action={<Button variant="primary" onClick={openRunSheet}>Pay people for this month</Button>}>
                  No payroll runs yet.
                </BkEmpty>
              }
            />
          </>
        )}
      </BkPage>
    </>
  );
}
