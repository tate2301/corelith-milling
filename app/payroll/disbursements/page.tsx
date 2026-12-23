"use client";

import * as React from "react";
import { differenceInCalendarDays, format } from "date-fns";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  Amt,
  BkEmpty,
  BkFinding,
  BkPage,
  BkPager,
  BkScroll,
  BkSelectionBar,
  BkTabs,
  BkTools,
  None,
  St,
  Worksheet,
  type WsColumn,
} from "@/components/books/ui";
import { BkQuietTools, downloadCsv } from "@/components/books/bk-list";
import { BooksLoading } from "@/components/books/books-state";
import {
  Button,
  Drawer,
  DrawerSection,
  Field,
  Input,
  Person,
  Select,
  useSelection,
} from "@/components/core";
import { PayrollShell } from "@/components/payroll/payroll-shell";
import { useToast } from "@/components/ui/use-toast";
import {
  fetchDisbursementBatches,
  fetchEmployeePayments,
  fetchPayrollRuns,
} from "@/lib/api";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { money } from "@/lib/books/format";

type DisbursementTab = "pending" | "paid" | "arrears" | "all";

function DisbursementsContent() {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  const urlTab = searchParams.get("tab") as DisbursementTab | null;
  const urlSearch = searchParams.get("q") ?? "";
  const urlPage = Number.parseInt(searchParams.get("page") ?? "1", 10);

  const [tab, setTab] = React.useState<DisbursementTab>(
    urlTab === "paid" || urlTab === "arrears" || urlTab === "all" ? urlTab : "pending"
  );
  const [search, setSearch] = React.useState(urlSearch);
  const [page, setPage] = React.useState(Number.isFinite(urlPage) && urlPage > 0 ? urlPage : 1);
  const pageSize = 20;

  React.useEffect(() => {
    const nextTab: DisbursementTab =
      urlTab === "paid" || urlTab === "arrears" || urlTab === "all" ? urlTab : "pending";
    setTab(nextTab);
    setPage(1);
  }, [urlTab]);

  // Drawer states
  const [createDrawerOpen, setCreateDrawerOpen] = React.useState(false);
  const [selectedRunId, setSelectedRunId] = React.useState(searchParams.get("runId") || "");
  const [batchMethod, setBatchMethod] = React.useState<"BANK" | "CASH" | "MOBILE">("BANK");
  const [cashCustodian, setCashCustodian] = React.useState("");
  const [autoApprove, setAutoApprove] = React.useState(true);
  const [batchNotes, setBatchNotes] = React.useState("");

  React.useEffect(() => {
    const runId = searchParams.get("runId");
    if (runId) {
      setSelectedRunId(runId);
      setCreateDrawerOpen(true);
    }
  }, [searchParams, setSelectedRunId, setCreateDrawerOpen]);

  const { data: employeePaymentsData } = useQuery({
    queryKey: ["employee-payments", "salary-outstanding-arrears"],
    queryFn: () => fetchEmployeePayments({ type: "SALARY", limit: 1000 }),
    enabled: tab === "arrears",
  });

  const arrearsRows = React.useMemo(() => {
    const payments = employeePaymentsData?.data ?? [];
    const today = new Date();
    return payments
      .map((payment) => {
        const paid = payment.paidAmount ?? 0;
        const outstandingAmount = Math.max(payment.amount - paid, 0);
        const dueDate = payment.dueDate ? new Date(payment.dueDate) : today;
        const overdueDays =
          outstandingAmount > 0 ? Math.max(differenceInCalendarDays(today, dueDate), 0) : 0;
        return {
          ...payment,
          outstandingAmount,
          overdueDays,
          isOverdue: overdueDays > 0,
        };
      })
      .filter((row) => row.outstandingAmount > 0.005);
  }, [employeePaymentsData]);

  const overdueCount = React.useMemo(
    () => arrearsRows.filter((r) => r.isOverdue).length,
    [arrearsRows]
  );

  // Sync state to URL
  const updateUrl = React.useCallback(
    (next: { tab?: string; q?: string; page?: number }) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next.tab !== undefined) {
        if (next.tab === "pending") params.delete("tab");
        else params.set("tab", next.tab);
      }
      if (next.q !== undefined) {
        if (!next.q) params.delete("q");
        else params.set("q", next.q);
      }
      if (next.page !== undefined) {
        if (next.page <= 1) params.delete("page");
        else params.set("page", String(next.page));
      }
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams]
  );

  const { data: batchesData } = useQuery({
    queryKey: ["disbursement-batches"],
    queryFn: () => fetchDisbursementBatches({ limit: 100 }),
  });
  const batches = React.useMemo(() => batchesData?.data ?? [], [batchesData]);

  const { data: runsData } = useQuery({
    queryKey: ["payroll-runs", "disbursement-picker"],
    queryFn: () => fetchPayrollRuns({ limit: 50 }),
  });
  const approvedRuns = React.useMemo(
    () => (runsData?.data ?? []).filter((r) => r.status === "APPROVED"),
    [runsData]
  );

  // Tab subsets
  const pendingBatches = React.useMemo(
    () => batches.filter((b) => b.status === "DRAFT" || b.status === "SUBMITTED" || b.status === "APPROVED"),
    [batches]
  );
  const paidBatches = React.useMemo(() => batches.filter((b) => b.status === "PAID"), [batches]);

  // Mutations
  const createBatchMutation = useMutation({
    mutationFn: async () =>
      fetchJson("/api/disbursements/batches", {
        method: "POST",
        body: JSON.stringify({
          payrollRunId: selectedRunId,
          method: batchMethod,
          cashCustodian: batchMethod === "CASH" ? cashCustodian.trim() || undefined : undefined,
          notes: batchNotes || undefined,
          autoApprove,
        }),
      }),
    onSuccess: () => {
      toast({ title: "Disbursement batch created" });
      setCreateDrawerOpen(false);
      setBatchNotes("");
      setCashCustodian("");
      void queryClient.invalidateQueries({ queryKey: ["disbursement-batches"] });
      void queryClient.invalidateQueries({ queryKey: ["payroll-runs"] });
    },
    onError: (err) => {
      toast({ title: "Failed to create batch", description: getApiErrorMessage(err), variant: "destructive" });
    },
  });

  // Filtered
  const currentList = tab === "pending" ? pendingBatches : tab === "paid" ? paidBatches : batches;
  const filteredBatches = React.useMemo(() => {
    let list = [...currentList];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (b) =>
          b.code.toLowerCase().includes(q) ||
          b.status.toLowerCase().includes(q) ||
          (b.notes && b.notes.toLowerCase().includes(q)) ||
          (b.cashCustodian && b.cashCustodian.toLowerCase().includes(q))
      );
    }
    return list;
  }, [currentList, search]);

  const filteredArrears = React.useMemo(() => {
    let list = [...arrearsRows];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (r) =>
          r.employee.name.toLowerCase().includes(q) ||
          r.employee.employeeId.toLowerCase().includes(q)
      );
    }
    return list;
  }, [arrearsRows, search]);

  const totalSum = React.useMemo(
    () => filteredBatches.reduce((sum, b) => sum + b.totalAmount, 0),
    [filteredBatches]
  );

  const totalArrearsSum = React.useMemo(
    () => filteredArrears.reduce((sum, r) => sum + r.outstandingAmount, 0),
    [filteredArrears]
  );

  const totalRows = tab === "arrears" ? filteredArrears.length : filteredBatches.length;
  const pageRows = React.useMemo(
    () => filteredBatches.slice((page - 1) * pageSize, page * pageSize),
    [filteredBatches, page, pageSize]
  );
  const pageArrearsRows = React.useMemo(
    () => filteredArrears.slice((page - 1) * pageSize, page * pageSize),
    [filteredArrears, page, pageSize]
  );

  const rowIds = React.useMemo(
    () => (tab === "arrears" ? pageArrearsRows.map((r) => r.id) : pageRows.map((r) => r.id)),
    [tab, pageArrearsRows, pageRows]
  );
  const selection = useSelection(rowIds);

  const handleExportCsv = () => {
    if (tab === "arrears") {
      downloadCsv(
        `outstanding-arrears-${new Date().toISOString().slice(0, 10)}.csv`,
        ["Employee", "Employee ID", "Due Date", "Overdue Days", "Scheduled Amount", "Paid Amount", "Outstanding Amount", "Status"],
        filteredArrears.map((r) => [
          r.employee.name,
          r.employee.employeeId,
          r.dueDate ? String(r.dueDate).slice(0, 10) : "",
          String(r.overdueDays),
          String(r.amount),
          String(r.paidAmount ?? 0),
          String(r.outstandingAmount),
          r.status,
        ])
      );
      return;
    }
    downloadCsv(
      `disbursements-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Batch Code", "Created Date", "Recipients", "Status", "Total Amount", "Custodian", "Notes"],
      filteredBatches.map((b) => [
        b.code,
        b.createdAt ? String(b.createdAt).slice(0, 10) : "",
        String(b.itemCount),
        b.status,
        String(b.totalAmount),
        b.cashCustodian || "",
        b.notes || "",
      ])
    );
  };

  const columns: Array<WsColumn<(typeof batches)[number]>> = [
    {
      key: "code",
      head: "Batch code",
      cell: (b) => (
        <>
          {b.code}
          {b.cashCustodian ? <span className="muted"> Custodian {b.cashCustodian}</span> : null}
          {b.notes ? <span className="muted truncate"> {b.notes}</span> : null}
        </>
      ),
    },
    {
      key: "date",
      head: "Created",
      className: "muted mono",
      cell: (b) => (b.createdAt ? format(new Date(b.createdAt), "dd MMM yyyy") : <None />),
    },
    {
      key: "count",
      head: "Recipients",
      className: "mono",
      cell: (b) => `${b.itemCount} ${b.itemCount === 1 ? "employee" : "employees"}`,
    },
    {
      key: "amount",
      head: "Total",
      right: true,
      cell: (b) => <Amt value={b.totalAmount} currency="USD" className="font-medium" />,
    },
    {
      key: "status",
      head: "Status",
      cell: (b) => {
        const tone =
          b.status === "PAID"
            ? "done"
            : b.status === "REJECTED"
            ? "bad"
            : b.status === "APPROVED"
            ? "info"
            : "warn";
        return <St tone={tone}>{BATCH_STATUS[b.status] ?? b.status}</St>;
      },
    },
  ];

  const arrearsColumns: Array<WsColumn<(typeof arrearsRows)[number]>> = [
    {
      key: "employee",
      head: "Employee",
      cell: (r) => (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Person name={r.employee.name} size={24} />
          <span>
            <span style={{ display: "block", fontWeight: 500 }}>{r.employee.name}</span>
            <span className="muted mono" style={{ fontSize: 11 }}>{r.employee.employeeId}</span>
          </span>
        </span>
      ),
    },
    {
      key: "dueDate",
      head: "Due date",
      className: "mono",
      cell: (r) => (r.dueDate ? format(new Date(r.dueDate), "dd MMM yyyy") : <None />),
    },
    {
      key: "aging",
      head: "Aging",
      cell: (r) => {
        if (!r.isOverdue) {
          return <span className="muted">Current</span>;
        }
        return (
          <span style={{ color: r.overdueDays > 30 ? "var(--color-danger)" : "var(--color-warning)", fontWeight: 500 }}>
            {r.overdueDays} days overdue
          </span>
        );
      },
    },
    {
      key: "amount",
      head: "Scheduled",
      right: true,
      cell: (r) => <Amt value={r.amount} currency="USD" />,
    },
    {
      key: "paid",
      head: "Paid",
      right: true,
      cell: (r) => <Amt value={r.paidAmount ?? 0} currency="USD" />,
    },
    {
      key: "outstanding",
      head: "Outstanding balance",
      right: true,
      cell: (r) => (
        <Amt
          value={r.outstandingAmount}
          currency="USD"
          className={r.isOverdue ? "font-medium text-danger" : "font-medium"}
        />
      ),
    },
    {
      key: "status",
      head: "Status",
      cell: (r) => {
        const tone = r.status === "PAID" ? "done" : r.status === "PARTIAL" ? "info" : "warn";
        return <St tone={tone}>{r.status}</St>;
      },
    },
  ];

  const totals = [
    `${totalRows} batches`,
    null,
    null,
    <Amt key="tot" value={totalSum} currency="USD" className="font-medium" />,
    `${pendingBatches.length} pending`,
  ];

  const arrearsTotals = [
    `${totalRows} balances`,
    null,
    null,
    null,
    null,
    <Amt key="tot" value={totalArrearsSum} currency="USD" className="font-medium" />,
    null,
  ];

  return (
    <PayrollShell
      activeTab="disbursements"
      title="Disbursements"
      primary={{
        label: "New batch",
        icon: "plus",
        shortcut: "N",
        onClick: () => {
          if (approvedRuns.length > 0 && !selectedRunId) {
            setSelectedRunId(approvedRuns[0].id);
          }
          setCreateDrawerOpen(true);
        },
      }}
    >
      <BkPage screen="disbursements" scroll={false}>
        <BkFinding
          fact={
            tab === "arrears"
              ? `${overdueCount} salary obligations are overdue. Pay arrears in full or partial batches.`
              : `${pendingBatches.length} ${pendingBatches.length === 1 ? "batch" : "batches"} waiting to be paid.`
          }
        />

        <BkTabs
          label="Disbursement status"
          value={tab}
          onChange={(v) => {
            const nextTab = v as DisbursementTab;
            setTab(nextTab);
            setPage(1);
            selection.clear();
            updateUrl({ tab: nextTab, page: 1 });
          }}
          items={[
            { value: "pending", label: "To pay", count: pendingBatches.length, icon: "bank" },
            { value: "paid", label: "Paid", count: paidBatches.length, icon: "done" },
            { value: "arrears", label: "Outstanding arrears", count: overdueCount, icon: "payments" },
            { value: "all", label: "All batches", count: batches.length, icon: "list" },
          ]}
        />

        <BkTools
          find={tab === "arrears" ? "Search staff name or ID..." : "Search batches..."}
          query={search}
          onFind={(q) => {
            setSearch(q);
            setPage(1);
            updateUrl({ q, page: 1 });
          }}
          count={totalRows}
          end={<BkQuietTools onExport={handleExportCsv} />}
        />

        <BkScroll>
          {tab === "arrears" ? (
            <Worksheet
              label="salary-arrears"
              rows={pageArrearsRows}
              rowKey={(r) => r.id}
              columns={arrearsColumns}
              totals={arrearsTotals}
              selection={{
                selected: selection.selected,
                toggle: selection.toggle,
                toggleAll: selection.toggleAll,
                all: selection.all,
                some: selection.some,
                labelOf: (r) => r.employee.name,
              }}
              empty={<BkEmpty>No outstanding salary arrears.</BkEmpty>}
            />
          ) : (
            <Worksheet
              label="disbursement-batches"
              rows={pageRows}
              rowKey={(b) => b.id}
              columns={columns}
              totals={totals}
              openHref={(b) => `/payroll/disbursements/${b.id}`}
              selection={{
                selected: selection.selected,
                toggle: selection.toggle,
                toggleAll: selection.toggleAll,
                all: selection.all,
                some: selection.some,
                labelOf: (b) => b.code,
              }}
              empty={<BkEmpty>No batches here.</BkEmpty>}
            />
          )}
        </BkScroll>

        <BkPager
          page={page}
          size={pageSize}
          total={totalRows}
          onPage={(p) => {
            setPage(p);
            updateUrl({ page: p });
          }}
        />

        <BkSelectionBar count={selection.selected.size} onClear={selection.clear}>
          <Button icon="export" onClick={handleExportCsv}>
            Export
          </Button>
        </BkSelectionBar>
      </BkPage>

      {/* CREATE BATCH DRAWER */}
      <Drawer
        open={createDrawerOpen}
        onOpenChange={setCreateDrawerOpen}
        title="New batch"
        sub="From an approved payroll run"
        width={480}
        footer={
          <>
            <Button onClick={() => setCreateDrawerOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={createBatchMutation.isPending}
              disabled={!selectedRunId}
              onClick={() => createBatchMutation.mutate()}
            >
              Create batch
            </Button>
          </>
        }
      >
        <DrawerSection title="Payroll run & payment method">
          <Field label="Approved payroll run" htmlFor="batch-run">
            <Select id="batch-run" value={selectedRunId} onChange={(e) => setSelectedRunId(e.target.value)}>
              <option value="">Choose a run</option>
              {approvedRuns.length === 0 ? (
                <option disabled>No approved runs waiting</option>
              ) : (
                approvedRuns.map((r) => (
                  <option key={r.id} value={r.id}>
                    Run {r.runNumber}, {r.period?.periodKey ?? "no period"} — {money(r.netTotal, "USD")} net
                  </option>
                ))
              )}
            </Select>
          </Field>

          <Field label="Disbursement method" htmlFor="batch-method">
            <Select
              id="batch-method"
              value={batchMethod}
              onChange={(e) => setBatchMethod(e.target.value as "BANK" | "CASH" | "MOBILE")}
            >
              <option value="BANK">Bank transfer</option>
              <option value="CASH">Cash payout</option>
              <option value="MOBILE">Mobile money (EcoCash / OneMoney)</option>
            </Select>
          </Field>

          {batchMethod === "CASH" ? (
            <Field label="Cash custodian" htmlFor="cash-custodian">
              <Input
                id="cash-custodian"
                placeholder="Staff member responsible for cash envelope payout"
                value={cashCustodian}
                onChange={(e) => setCashCustodian(e.target.value)}
              />
            </Field>
          ) : null}

          <Field label="Notes" htmlFor="batch-notes" optional>
            <Input
              id="batch-notes"
              placeholder="e.g. October month-end salaries"
              value={batchNotes}
              onChange={(e) => setBatchNotes(e.target.value)}
            />
          </Field>

          <label className="flex items-center gap-2 cursor-pointer pt-2 text-sm text-foreground">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
              checked={autoApprove}
              onChange={(e) => setAutoApprove(e.target.checked)}
            />
            <span>Auto-approve batch for disbursement</span>
          </label>
        </DrawerSection>
      </Drawer>

    </PayrollShell>
  );
}

const BATCH_STATUS: Record<string, string> = { DRAFT: "Draft", SUBMITTED: "Waiting for approval", APPROVED: "Approved", PAID: "Paid", REJECTED: "Rejected" };

export default function DisbursementsPage() {
  return (
    <React.Suspense
      fallback={
        <PayrollShell activeTab="disbursements">
          <BooksLoading />
        </PayrollShell>
      }
    >
      <DisbursementsContent />
    </React.Suspense>
  );
}
