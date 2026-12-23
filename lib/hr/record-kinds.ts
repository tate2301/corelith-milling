import { fetchJson } from "@/lib/api-client";
import type { Grant, RailRow, RecordAction, RecordChart, RecordKind, RecordStep } from "@/lib/retail/record-kinds/types";

/**
 * Workforce (HR) and Payroll record kinds on core's flagship RecordFrame
 * (00-foundations 5.6) — matching Retail's customerKind and Maintenance's
 * equipmentKind / workOrderKind.
 */

const ZONE = "Africa/Harare";
const EMP_EDIT: Grant = ["hr.employees", "update"];
const COMP_EDIT: Grant = ["hr.compensation", "create"];
const LEAVE_CREATE: Grant = ["hr.leave", "create"];
const PAY_VIEW: Grant = ["hr.payroll", "view"];
const PAY_CREATE: Grant = ["hr.payroll", "create"];
const PAY_EDIT: Grant = ["hr.payroll", "update"];
const PAY_APPROVE: Grant = ["hr.payroll", "delete"];
const DISB_EDIT: Grant = ["hr.disbursements", "create"];
const ATT_EDIT: Grant = ["hr.attendance", "update"];

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" }) : "—";
const normCur = (raw: string | null | undefined): "USD" | "ZWG" => {
  const c = (raw ?? "USD").trim().toUpperCase();
  return c === "ZWG" || c === "ZIG" ? "ZWG" : "USD";
};
const fmtMoney = (amount: number, currency: "USD" | "ZWG" = "USD") => {
  const prefix = currency === "ZWG" ? "ZiG " : "US$";
  return `${prefix}${amount.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const fmtDual = (usd: number, zwg: number) => {
  const parts: string[] = [];
  if (usd > 0 || zwg === 0) parts.push(fmtMoney(usd, "USD"));
  if (zwg > 0) parts.push(fmtMoney(zwg, "ZWG"));
  return parts.join(" + ");
};
const titleCase = (raw: string | null | undefined) =>
  raw ? raw.charAt(0) + raw.slice(1).toLowerCase().replace(/_/g, " ") : "—";

function textEdit(
  key: string,
  label: string,
  value: string | null | undefined,
  field: string,
  requires: Grant,
  opts: { mono?: boolean } = {},
): RailRow {
  return {
    key,
    label,
    value: value || "—",
    muted: !value,
    mono: Boolean(opts.mono && value),
    edit: {
      field,
      type: "text",
      initial: value ?? "",
      mono: opts.mono,
      parse: (typed: string) => typed.trim() || null,
      requires,
    },
  };
}

/* ──────────────────────────────────────────────────────────────────────────
   1. Employee Record (`/people/[id]`)
   ────────────────────────────────────────────────────────────────────────── */

export type EmployeeRecord = {
  id: string;
  employeeId: string;
  name: string;
  phone: string | null;
  passportPhotoUrl: string | null;
  nationalIdNumber: string | null;
  villageOfOrigin: string | null;
  nextOfKinName: string | null;
  nextOfKinPhone: string | null;
  jobTitle: string | null;
  position: string;
  employmentType: string;
  hireDate: string | null;
  terminationDate: string | null;
  dateOfBirth: string | null;
  hasDisability: boolean;
  taxNumber: string | null;
  nssaNumber: string | null;
  taxStatus: string;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankBranchCode: string | null;
  mobileMoneyProvider: string | null;
  mobileMoneyNumber: string | null;
  defaultCurrency: string;
  isActive: boolean;
  user: { id: string; email: string; name: string; role: string } | null;
  department: { id: string; code: string; name: string } | null;
  grade: { id: string; code: string; name: string; rank: number } | null;
  supervisor: { id: string; employeeId: string; name: string } | null;
  supervisees: Array<{ id: string; employeeId: string; name: string }>;
  fixedSalary: { monthlyAmount: number; currency: string; isActive: boolean } | null;
  compensationProfiles?: Array<{
    id: string;
    baseAmount: number | string;
    currency: string;
    status: string;
    workflowStatus: string;
  }>;
  attendance: Array<{ id: string; status: string; overtime: number | null }>;
  leaveRequests: Array<{ id: string; status: string; workingDays: number | string }>;
  payrollLineItems: Array<{
    id: string;
    netAmount: number | string;
    currency: string;
    createdAt: string;
    run?: { period?: { periodKey: string } };
  }>;
  hrIncidents: Array<{ id: string; status: string }>;
};

function employeeSalaries(emp: EmployeeRecord) {
  let usd = 0;
  let zwg = 0;
  const active = (emp.compensationProfiles ?? []).filter((p) => p.status === "ACTIVE" && p.workflowStatus === "APPROVED");
  if (active.length > 0) {
    for (const p of active) {
      if (normCur(p.currency) === "ZWG") zwg += Number(p.baseAmount);
      else usd += Number(p.baseAmount);
    }
  } else if (emp.fixedSalary?.isActive) {
    if (normCur(emp.fixedSalary.currency) === "ZWG") zwg = Number(emp.fixedSalary.monthlyAmount);
    else usd = Number(emp.fixedSalary.monthlyAmount);
  }
  return { usd, zwg, hasSalary: usd > 0 || zwg > 0 };
}

function employeePayChart(emp: EmployeeRecord): RecordChart | null {
  const lines = emp.payrollLineItems ?? [];
  if (lines.length === 0) return null;
  const byPeriod = new Map<string, number>();
  for (const line of lines) {
    if (normCur(line.currency) !== "USD") continue;
    const key = line.run?.period?.periodKey ?? line.createdAt.slice(0, 7);
    byPeriod.set(key, (byPeriod.get(key) ?? 0) + Number(line.netAmount));
  }
  const entries = Array.from(byPeriod.entries()).sort(([a], [b]) => a.localeCompare(b)).slice(-12);
  if (entries.length === 0) return null;
  return {
    title: "Monthly net pay (USD)",
    unit: "US$",
    bars: entries.map(([period, value]) => ({
      label: period,
      tick: period.slice(5),
      value,
      text: fmtMoney(value, "USD"),
    })),
    tick: (v) => (v === 0 ? "0" : `US$${Math.round(v).toLocaleString("en-GB")}`),
  };
}

export const employeeKind: RecordKind<EmployeeRecord> = {
  type: "Employee",
  back: { label: "Staff", href: "/people" },
  queryKey: (id) => ["employee", id],
  load: (id) => fetchJson<EmployeeRecord>(`/api/employees/${id}`),
  endpoint: (id) => `/api/employees/${id}`,
  title: (emp) => emp.name,
  reference: (emp) => emp.employeeId,
  primary: (emp) => ({
    key: "salary",
    label: employeeSalaries(emp).hasSalary ? "Adjust salary" : "Set salary",
    requires: [COMP_EDIT],
    do: { sheet: "hr-compensation", id: emp.id },
  }),
  actions: (emp) => [
    { key: "leave", label: "Record leave", requires: [LEAVE_CREATE], do: { sheet: "hr-leave", params: { employee: emp.id } } },
    { key: "edit", label: "Edit details", requires: [EMP_EDIT], do: { sheet: "hr-employee", id: emp.id } },
  ],
  more: (emp): RecordAction[] => [
    { key: "incident", label: "Log incident", requires: [EMP_EDIT], do: { sheet: "hr-incident", params: { employee: emp.id } } },
    emp.isActive
      ? {
          key: "deactivate",
          label: "Deactivate employee",
          tone: "bad",
          requires: [EMP_EDIT],
          do: {
            post: {
              url: `/api/employees/${emp.id}`,
              method: "PATCH",
              body: { isActive: false },
              done: `${emp.name} deactivated.`,
              ask: {
                title: `Deactivate ${emp.name}?`,
                body: "They will be excluded from upcoming payroll runs. Their payslip and attendance history stays intact.",
                keep: "Keep active",
                go: "Deactivate",
                fill: "bad",
              },
            },
          },
        }
      : {
          key: "reactivate",
          label: "Reactivate employee",
          requires: [EMP_EDIT],
          do: {
            post: {
              url: `/api/employees/${emp.id}`,
              method: "PATCH",
              body: { isActive: true },
              done: `${emp.name} is active again.`,
            },
          },
        },
  ],
  banner: (emp) => {
    if (!emp.isActive) {
      return {
        lead: "Inactive.",
        text: emp.terminationDate ? `Marked inactive on ${day(emp.terminationDate)}. Excluded from new payroll runs.` : "Excluded from new payroll runs.",
      };
    }
    const sal = employeeSalaries(emp);
    const hasPayout = Boolean(emp.bankAccountNumber || emp.mobileMoneyNumber);
    if (!sal.hasSalary || !hasPayout) {
      const gaps: string[] = [];
      if (!sal.hasSalary) gaps.push("monthly salary");
      if (!hasPayout) gaps.push("bank or mobile money payout details");
      return {
        lead: "Not ready for payday.",
        text: `Missing ${gaps.join(" and ")}. Click Adjust salary or edit payout fields in the details rail.`,
      };
    }
    return null;
  },
  chips: (emp) => {
    const sal = employeeSalaries(emp);
    return [
      emp.isActive ? { label: "Active", tone: "ok" } : { label: "Inactive", tone: "plain" },
      { label: titleCase(emp.employmentType), tone: "plain" },
      ...(emp.department ? [{ label: emp.department.name, tone: "plain" as const }] : []),
      ...(sal.usd > 0 && sal.zwg > 0 ? [{ label: "Split USD + ZiG", tone: "info" as const }] : []),
    ];
  },
  figure: (emp) => {
    const sal = employeeSalaries(emp);
    return {
      label: "Base pay / mo",
      value: sal.hasSalary ? fmtDual(sal.usd, sal.zwg) : "Not set",
      tone: sal.hasSalary ? undefined : "warn",
    };
  },
  kpis: (emp) => {
    const lines = emp.payrollLineItems ?? [];
    let ytdUsd = 0;
    let ytdZwg = 0;
    for (const l of lines) {
      if (normCur(l.currency) === "ZWG") ytdZwg += Number(l.netAmount);
      else ytdUsd += Number(l.netAmount);
    }
    const hasPayout = Boolean(emp.bankAccountNumber || emp.mobileMoneyNumber);
    const payoutLabel = emp.bankAccountNumber
      ? `Bank · ${emp.bankName || "Account"}`
      : emp.mobileMoneyNumber
        ? `${emp.mobileMoneyProvider || "Mobile"} · ${emp.mobileMoneyNumber}`
        : "Not set";
    const approvedLeaveDays = (emp.leaveRequests ?? [])
      .filter((r) => r.status === "APPROVED")
      .reduce((s, r) => s + Number(r.workingDays), 0);
    const openIncidents = (emp.hrIncidents ?? []).filter((i) => i.status !== "RESOLVED" && i.status !== "CLOSED").length;
    return [
      { label: "Total net paid", value: fmtDual(ytdUsd, ytdZwg), note: `${lines.length} ${lines.length === 1 ? "payslip" : "payslips"}` },
      { label: "Payout channel", value: hasPayout ? "Ready" : "Missing", leadTone: hasPayout ? "ok" : "warn", note: payoutLabel },
      { label: "Approved leave", value: `${approvedLeaveDays} d`, note: `${emp.leaveRequests?.length ?? 0} total requests` },
      { label: "Attendance logs", value: String(emp.attendance?.length ?? 0), note: openIncidents > 0 ? `${openIncidents} open incident${openIncidents === 1 ? "" : "s"}` : "No open incidents" },
    ];
  },
  chart: (emp) => employeePayChart(emp),
  tabs: [
    { key: "pay", label: "Payslips & pay", source: "payroll-run-lines", parent: "employee", columns: ["periodKey", "currency", "basic", "extras", "deductions", "net"] },
    { key: "leave", label: "Leave", source: "hr-leave-requests", parent: "employee", columns: ["leaveType", "startDate", "endDate", "days", "status", "reason"] },
    { key: "attendance", label: "Attendance", source: "hr-attendance", parent: "employee", columns: ["date", "shift", "status", "overtime", "notes"] },
    { key: "incidents", label: "Incidents", source: "hr-incidents", parent: "employee", columns: ["incidentDate", "title", "incidentType", "severity", "status"] },
    { key: "activity", label: "Activity" },
  ],
  rail: (emp) => [
    {
      title: "Role & placement",
      hint: true,
      rows: [
        textEdit("jobTitle", "Job title", emp.jobTitle, "jobTitle", EMP_EDIT),
        {
          key: "department",
          label: "Department",
          value: emp.department?.name ?? "—",
          muted: !emp.department,
          edit: {
            field: "departmentId",
            type: "auto",
            initial: emp.department?.id ?? "",
            lookup: { noun: "hr-department", picked: emp.department ? { id: emp.department.id, label: emp.department.name } : null },
            requires: EMP_EDIT,
          },
        },
        {
          key: "grade",
          label: "Pay grade",
          value: emp.grade ? `${emp.grade.name} (${emp.grade.code})` : "—",
          muted: !emp.grade,
          edit: {
            field: "gradeId",
            type: "auto",
            initial: emp.grade?.id ?? "",
            lookup: { noun: "hr-job-grade", picked: emp.grade ? { id: emp.grade.id, label: emp.grade.name } : null },
            requires: EMP_EDIT,
          },
        },
        {
          key: "supervisor",
          label: "Reports to",
          value: emp.supervisor ? "" : "Nobody",
          muted: !emp.supervisor,
          ...(emp.supervisor ? { links: [{ label: emp.supervisor.name, href: `/people/${emp.supervisor.id}` }] } : {}),
          edit: {
            field: "supervisorId",
            type: "auto",
            initial: emp.supervisor?.id ?? "",
            lookup: { noun: "hr-employee", picked: emp.supervisor ? { id: emp.supervisor.id, label: emp.supervisor.name } : null },
            requires: EMP_EDIT,
          },
        },
        {
          key: "hireDate",
          label: "Hire date",
          value: day(emp.hireDate),
          muted: !emp.hireDate,
          edit: {
            field: "hireDate",
            type: "date",
            initial: emp.hireDate ? emp.hireDate.slice(0, 10) : "",
            requires: EMP_EDIT,
          },
        },
      ],
    },
    {
      title: "Payout & banking",
      rows: [
        textEdit("bankName", "Bank", emp.bankName, "bankName", EMP_EDIT),
        textEdit("bankAccountNumber", "Account no.", emp.bankAccountNumber, "bankAccountNumber", EMP_EDIT, { mono: true }),
        textEdit("bankBranchCode", "Branch code", emp.bankBranchCode, "bankBranchCode", EMP_EDIT, { mono: true }),
        textEdit("mobileMoneyProvider", "Mobile provider", emp.mobileMoneyProvider, "mobileMoneyProvider", EMP_EDIT),
        textEdit("mobileMoneyNumber", "Mobile number", emp.mobileMoneyNumber, "mobileMoneyNumber", EMP_EDIT, { mono: true }),
      ],
    },
    {
      title: "Statutory & tax",
      rows: [
        textEdit("nationalIdNumber", "National ID", emp.nationalIdNumber, "nationalIdNumber", EMP_EDIT, { mono: true }),
        textEdit("taxNumber", "ZIMRA BP / Tax", emp.taxNumber, "taxNumber", EMP_EDIT, { mono: true }),
        textEdit("nssaNumber", "NSSA number", emp.nssaNumber, "nssaNumber", EMP_EDIT, { mono: true }),
        { key: "taxStatus", label: "Tax status", value: titleCase(emp.taxStatus) },
      ],
    },
    {
      title: "Contact & sign-in",
      rows: [
        textEdit("phone", "Phone", emp.phone, "phone", EMP_EDIT, { mono: true }),
        textEdit("villageOfOrigin", "Location", emp.villageOfOrigin, "villageOfOrigin", EMP_EDIT),
        textEdit("nextOfKinName", "Next of kin", emp.nextOfKinName, "nextOfKinName", EMP_EDIT),
        textEdit("nextOfKinPhone", "Kin phone", emp.nextOfKinPhone, "nextOfKinPhone", EMP_EDIT, { mono: true }),
        { key: "signin", label: "Workspace sign-in", value: emp.user ? emp.user.email : "HR & Payroll only", muted: !emp.user },
      ],
    },
  ],
  invalidates: [["list"], ["employees"], ["payroll"]],
};

/* ──────────────────────────────────────────────────────────────────────────
   2. Payroll Period Record (`/payroll/periods/[id]`)
   ────────────────────────────────────────────────────────────────────────── */

export type PayrollPeriodRecord = {
  id: string;
  periodKey: string;
  cycle: "MONTHLY" | "FORTNIGHTLY";
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "PROCESSING" | "CLOSED";
  startDate: string;
  endDate: string;
  dueDate: string | null;
  notes: string | null;
  isAutoGenerated: boolean;
  activeStaffCount: number;
  createdBy: { id: string; name: string } | null;
  runs: Array<{
    id: string;
    runNumber: number;
    status: string;
    grossTotal: number | string;
    deductionsTotal: number | string;
    netTotal: number | string;
    lineItems: Array<{ currency: string; grossAmount: number | string; deductionsTotal: number | string; netAmount: number | string }>;
  }>;
};

function periodLatestSums(p: PayrollPeriodRecord) {
  const latest = p.runs[0];
  if (!latest) return { usdGross: 0, zwgGross: 0, usdNet: 0, zwgNet: 0, usdDed: 0, zwgDed: 0 };
  let usdGross = 0, zwgGross = 0, usdNet = 0, zwgNet = 0, usdDed = 0, zwgDed = 0;
  for (const l of latest.lineItems) {
    if (normCur(l.currency) === "ZWG") {
      zwgGross += Number(l.grossAmount);
      zwgDed += Number(l.deductionsTotal);
      zwgNet += Number(l.netAmount);
    } else {
      usdGross += Number(l.grossAmount);
      usdDed += Number(l.deductionsTotal);
      usdNet += Number(l.netAmount);
    }
  }
  if (latest.lineItems.length === 0) {
    usdGross = Number(latest.grossTotal);
    usdDed = Number(latest.deductionsTotal);
    usdNet = Number(latest.netTotal);
  }
  return { usdGross, zwgGross, usdNet, zwgNet, usdDed, zwgDed };
}

export const payrollPeriodKind: RecordKind<PayrollPeriodRecord> = {
  type: "PayrollPeriod",
  back: { label: "Periods", href: "/payroll/periods" },
  queryKey: (id) => ["payroll-period", id],
  load: (id) => fetchJson<PayrollPeriodRecord>(`/api/payroll/periods/${id}`),
  endpoint: (id) => `/api/payroll/periods/${id}`,
  title: (p) => `Period ${p.periodKey}`,
  reference: (p) => (p.cycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly"),
  primary: (p) =>
    p.status !== "CLOSED"
      ? { key: "run", label: "Run payroll", requires: [PAY_CREATE], do: { sheet: "payroll-run-new", params: { period: p.id } } }
      : p.runs[0]
        ? { key: "open", label: "Open latest run", requires: [PAY_VIEW], do: { href: `/payroll/runs/${p.runs[0].id}` } }
        : null,
  more: (p): RecordAction[] => {
    const locked = p.status === "CLOSED" || p.runs.some((r) => r.status === "SUBMITTED" || r.status === "APPROVED" || r.status === "POSTED");
    return locked
      ? []
      : [
          {
            key: "delete",
            label: "Delete period",
            tone: "bad",
            requires: [PAY_APPROVE],
            do: {
              post: {
                url: `/api/payroll/periods/${p.id}`,
                method: "DELETE",
                done: `Period ${p.periodKey} deleted.`,
                ask: {
                  title: `Delete period ${p.periodKey}?`,
                  body: "Any draft runs inside this period will also be removed.",
                  keep: "Keep it",
                  go: "Delete period",
                  fill: "bad",
                },
              },
            },
          },
        ];
  },
  steps: (p): RecordStep[] => {
    const hasRun = p.runs.length > 0;
    const hasApproved = p.runs.some((r) => r.status === "APPROVED" || r.status === "POSTED");
    const isClosed = p.status === "CLOSED";
    return [
      { label: "Open", state: hasRun ? "done" : "now" },
      { label: "Calculated", state: hasApproved ? "done" : hasRun ? "now" : "todo" },
      { label: "Approved", state: isClosed ? "done" : hasApproved ? "now" : "todo" },
      { label: "Closed", state: isClosed ? "done" : "todo" },
    ];
  },
  chips: (p) => [
    { label: `${day(p.startDate)} – ${day(p.endDate)}`, tone: "plain" },
    { label: p.isAutoGenerated ? "Auto-created" : "Manual", tone: "plain" },
  ],
  figure: (p) => {
    const sums = periodLatestSums(p);
    return p.runs.length > 0
      ? { label: "Latest run net", value: fmtDual(sums.usdNet, sums.zwgNet) }
      : { label: "Pay runs", value: "None yet" };
  },
  kpis: (p) => {
    const sums = periodLatestSums(p);
    return [
      { label: "Active staff", value: String(p.activeStaffCount), note: "eligible in workforce" },
      { label: "Runs in period", value: String(p.runs.length), note: p.runs[0] ? `Latest: Run ${p.runs[0].runNumber} (${titleCase(p.runs[0].status)})` : "Click Run payroll to start" },
      { label: "Latest gross", value: p.runs.length > 0 ? fmtDual(sums.usdGross, sums.zwgGross) : "—", note: "before PAYE & NSSA" },
      { label: "Payday", value: day(p.dueDate), note: p.status === "CLOSED" ? "Period closed" : "Target payout date" },
    ];
  },
  tabs: [
    { key: "runs", label: "Pay runs", source: "payroll-runs", parent: "period", columns: ["runLabel", "staffCount", "usdNet", "zwgNet", "preparedBy", "status"] },
    { key: "activity", label: "Activity" },
  ],
  rail: (p) => [
    {
      title: "Schedule",
      hint: p.status !== "CLOSED",
      rows: [
        { key: "periodKey", label: "Period key", value: p.periodKey, mono: true },
        { key: "cycle", label: "Cycle", value: p.cycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly" },
        { key: "startDate", label: "Starts", value: day(p.startDate), mono: true },
        { key: "endDate", label: "Ends", value: day(p.endDate), mono: true },
        {
          key: "dueDate",
          label: "Payday",
          value: day(p.dueDate),
          mono: true,
          ...(p.status !== "CLOSED"
            ? { edit: { field: "dueDate", type: "date" as const, initial: p.dueDate ? p.dueDate.slice(0, 10) : "", requires: PAY_EDIT } }
            : {}),
        },
        textEdit("notes", "Notes", p.notes, "notes", PAY_EDIT),
        { key: "createdBy", label: "Created by", value: p.createdBy?.name ?? "System" },
      ],
    },
  ],
  invalidates: [["list"], ["payroll-periods"], ["payroll"]],
};

/* ──────────────────────────────────────────────────────────────────────────
   3. Payroll Run Record (`/payroll/runs/[id]`)
   ────────────────────────────────────────────────────────────────────────── */

export type PayrollRunRecord = {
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
    currency?: string;
  }>;
  disbursementBatches?: Array<{
    id: string;
    code: string;
    status: string;
    method: string;
    totalAmount: number | string;
    itemCount: number;
    paidAt: string | null;
  }>;
  lineItems: Array<{
    id: string;
    currency?: string;
    grossAmount?: number | string;
    baseAmount: number | string;
    deductionsTotal: number | string;
    netAmount: number | string;
    employee: { id: string; name: string; employeeId: string };
  }>;
};

function runCurrencyTotals(run: PayrollRunRecord) {
  let usdGross = 0, zwgGross = 0, usdDed = 0, zwgDed = 0, usdNet = 0, zwgNet = 0;
  for (const l of run.lineItems) {
    const gross = l.grossAmount !== undefined ? Number(l.grossAmount) : Number(l.baseAmount);
    if (normCur(l.currency) === "ZWG") {
      zwgGross += gross;
      zwgDed += Number(l.deductionsTotal);
      zwgNet += Number(l.netAmount);
    } else {
      usdGross += gross;
      usdDed += Number(l.deductionsTotal);
      usdNet += Number(l.netAmount);
    }
  }
  if (run.lineItems.length === 0) {
    usdGross = Number(run.grossTotal);
    usdDed = Number(run.deductionsTotal);
    usdNet = Number(run.netTotal);
  }
  return { usdGross, zwgGross, usdDed, zwgDed, usdNet, zwgNet };
}

export const payrollRunKind: RecordKind<PayrollRunRecord> = {
  type: "PayrollRun",
  back: { label: "Pay runs", href: "/payroll/runs" },
  queryKey: (id) => ["payroll-run", id],
  load: (id) => fetchJson<PayrollRunRecord>(`/api/payroll/runs/${id}`),
  endpoint: (id) => `/api/payroll/runs/${id}`,
  title: (r) => `Run ${r.runNumber} · ${r.period.periodKey}`,
  reference: (r) => r.period.periodKey,
  primary: (r): RecordAction | null => {
    if (r.status === "DRAFT" || r.status === "REJECTED") {
      return { key: "submit", label: "Check and submit", requires: [PAY_EDIT], do: { event: "preclose" } };
    }
    if (r.status === "SUBMITTED") {
      return {
        key: "approve",
        label: "Approve run",
        requires: [PAY_APPROVE],
        do: { post: { url: `/api/payroll/runs/${r.id}/approve`, done: "Payroll run approved." } },
      };
    }
    if (r.status === "APPROVED") {
      const hasReq = (r.fundingRequisitions?.length ?? 0) > 0;
      if (!hasReq) {
        return {
          key: "request-funds",
          label: "Request funds from Finance",
          requires: [PAY_EDIT],
          do: {
            post: {
              url: `/api/payroll/runs/${r.id}/request-funds`,
              body: { notes: `Funding request for Payroll Run #${r.runNumber} (${r.period.periodKey})` },
              done: "Funding requisition submitted to Finance.",
            },
          },
        };
      }
      return { key: "disburse", label: "Create payout batch", requires: [DISB_EDIT], do: { sheet: "payroll-disbursement", params: { run: r.id } } };
    }
    return null;
  },
  actions: (r): RecordAction[] => [
    ...(r.status === "DRAFT" || r.status === "REJECTED"
      ? [{ key: "adjust", label: "Add adjustment", requires: [PAY_EDIT], do: { sheet: "payroll-adjustment", params: { run: r.id } } } satisfies RecordAction]
      : []),
    ...(r.status === "SUBMITTED"
      ? [
          {
            key: "reject",
            label: "Reject",
            tone: "bad",
            requires: [PAY_APPROVE],
            do: {
              post: {
                url: `/api/payroll/runs/${r.id}/reject`,
                done: "Payroll run rejected.",
                ask: {
                  title: "Reject this payroll run?",
                  body: "It returns to Draft so corrections can be made and resubmitted.",
                  keep: "Cancel",
                  go: "Reject run",
                  fill: "bad",
                  field: { key: "note", label: "Reason for rejection", placeholder: "Explain what needs correction…", min: 3, max: 500, needed: "Enter a reason for rejection." },
                },
              },
            },
          } satisfies RecordAction,
        ]
      : []),
    ...(r.status === "APPROVED" && (r.fundingRequisitions?.length ?? 0) === 0
      ? [{ key: "disburse", label: "Create payout batch", requires: [DISB_EDIT], do: { sheet: "payroll-disbursement", params: { run: r.id } } } satisfies RecordAction]
      : []),
  ],
  more: (r): RecordAction[] => [
    { key: "returns", label: "Open statutory returns & P2", requires: [PAY_VIEW], do: { href: `/payroll/statutory/returns?period=${r.period.periodKey}` } },
    { key: "period", label: `Open period ${r.period.periodKey}`, requires: [PAY_VIEW], do: { href: `/payroll/periods/${r.period.id}` } },
  ],
  banner: (r) => {
    if (r.status === "REJECTED") {
      return {
        lead: "Rejected.",
        text: r.notes || "Review lines or add adjustments, then click Check and submit to resubmit.",
        tone: "bad",
      };
    }
    if (r.status === "APPROVED" && (r.fundingRequisitions?.length ?? 0) === 0) {
      return {
        lead: "Approved and ready for Finance funding.",
        text: "Raise a Finance requisition so treasury can release funds before issuing disbursements.",
        action: {
          label: "Request funds",
          post: `/api/payroll/runs/${r.id}/request-funds`,
          body: { notes: `Funding request for Payroll Run #${r.runNumber} (${r.period.periodKey})` },
          done: "Funding requisition created in Finance → Requisitions.",
          requires: PAY_EDIT,
        },
      };
    }
    return null;
  },
  steps: (r): RecordStep[] => {
    const reqs = r.fundingRequisitions ?? [];
    const funded = reqs.some((q) => q.status === "APPROVED" || q.status === "PAID" || q.status === "ORDERED");
    const batches = r.disbursementBatches ?? [];
    const paid = r.status === "POSTED" || (batches.length > 0 && batches.every((b) => b.status === "PAID"));
    const isDraft = r.status === "DRAFT" || r.status === "REJECTED";
    const isSub = r.status === "SUBMITTED";
    const isAppr = r.status === "APPROVED" || r.status === "POSTED";
    return [
      { label: "Draft", state: isDraft ? "now" : "done" },
      { label: "Submitted", state: isSub ? "now" : isAppr ? "done" : "todo" },
      { label: "Approved", state: isAppr ? "done" : "todo" },
      { label: "Funded", state: funded || paid ? "done" : isAppr ? "now" : "todo" },
      { label: "Paid", state: paid ? "done" : funded ? "now" : "todo" },
    ];
  },
  chips: (r) => {
    const sums = runCurrencyTotals(r);
    return [
      ...(r.period.startDate && r.period.endDate ? [{ label: `${day(r.period.startDate)} – ${day(r.period.endDate)}`, tone: "plain" as const }] : []),
      ...(sums.usdNet > 0 && sums.zwgNet > 0 ? [{ label: "USD + ZiG", tone: "info" as const }] : sums.zwgNet > 0 ? [{ label: "ZiG", tone: "info" as const }] : [{ label: "USD", tone: "plain" as const }]),
    ];
  },
  figure: (r) => {
    const sums = runCurrencyTotals(r);
    return { label: "Net pay", value: fmtDual(sums.usdNet, sums.zwgNet) };
  },
  kpis: (r) => {
    const sums = runCurrencyTotals(r);
    return [
      { label: "Employees", value: String(r.lineItems.length), note: "payslip lines" },
      { label: "Gross pay", value: fmtDual(sums.usdGross, sums.zwgGross), note: "basic + allowances" },
      { label: "Deductions", value: fmtDual(sums.usdDed, sums.zwgDed), note: "PAYE, AIDS levy, NSSA" },
      { label: "Net pay", value: fmtDual(sums.usdNet, sums.zwgNet), note: "payable to staff" },
    ];
  },
  railTop: (r) => {
    const net = Number(r.netTotal) || 0;
    const paid = (r.disbursementBatches ?? []).filter((b) => b.status === "PAID").reduce((s, b) => s + Number(b.totalAmount), 0);
    const pct = net > 0 ? Math.min(100, Math.round((paid / net) * 100)) : 0;
    return {
      meter: {
        label: "Disbursement progress",
        value: `${pct}% paid`,
        pct,
        note: `${fmtMoney(paid, "USD")} of ${fmtMoney(net, "USD")} disbursed`,
      },
    };
  },
  tabs: [
    { key: "lines", label: "Payslip lines", source: "payroll-run-lines", parent: "run", columns: ["employee", "employeeId", "currency", "basic", "extras", "deductions", "net"] },
    { key: "adjustments", label: "Adjustments", source: "payroll-run-adjustments", parent: "run", columns: ["employee", "reason", "amountDelta", "status"] },
    { key: "batches", label: "Payout batches", source: "payroll-disbursements", parent: "run", columns: ["code", "method", "itemCount", "totalAmount", "status", "createdAt"] },
    { key: "activity", label: "Activity" },
  ],
  rail: (r) => [
    {
      title: "Run details",
      hint: r.status === "DRAFT",
      rows: [
        { key: "period", label: "Period", value: "", links: [{ label: r.period.periodKey, href: `/payroll/periods/${r.period.id}` }] },
        { key: "prepared", label: "Prepared by", value: r.createdBy?.name ?? "System" },
        { key: "submitted", label: "Submitted", value: r.submittedBy ? `${r.submittedBy.name} · ${day(r.submittedAt)}` : "Not submitted", muted: !r.submittedBy },
        { key: "approved", label: "Approved", value: r.approvedBy ? `${r.approvedBy.name} · ${day(r.approvedAt)}` : "Waiting", muted: !r.approvedBy },
        ...(r.status === "DRAFT"
          ? [textEdit("notes", "Notes", r.notes, "notes", PAY_EDIT)]
          : [{ key: "notes", label: "Notes", value: r.notes || "—", muted: !r.notes }]),
      ],
    },
    {
      title: "Finance funding",
      rows:
        r.fundingRequisitions && r.fundingRequisitions.length > 0
          ? r.fundingRequisitions.map((req) => ({
              key: req.id,
              label: titleCase(req.status),
              value: fmtMoney(Number(req.totalAmount), normCur(req.currency)),
              mono: true,
              links: [{ label: req.requisitionNumber, href: `/books/requisitions/${req.id}` }],
            }))
          : [{ key: "none", label: "No funding requisition yet", value: "", muted: true }],
    },
    {
      title: "Payout batches",
      rows:
        r.disbursementBatches && r.disbursementBatches.length > 0
          ? r.disbursementBatches.map((b) => ({
              key: b.id,
              label: `${titleCase(b.method)} · ${titleCase(b.status)}`,
              value: fmtMoney(Number(b.totalAmount), "USD"),
              mono: true,
              links: [{ label: b.code, href: `/payroll/disbursements/${b.id}` }],
            }))
          : [{ key: "none", label: "No payout batches yet", value: "", muted: true }],
    },
  ],
  invalidates: [["list"], ["payroll-runs"], ["payroll-periods"], ["payroll"]],
};

/* ──────────────────────────────────────────────────────────────────────────
   4. Disbursement Batch (`/payroll/disbursements/[id]`), Roster, Incident
   ────────────────────────────────────────────────────────────────────────── */

export type DisbursementBatchRecord = {
  id: string;
  code: string;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "PAID" | "REJECTED";
  method: string;
  totalAmount: number | string;
  itemCount: number;
  notes: string | null;
  cashCustodian: string | null;
  cashIssuedAt: string | null;
  createdAt: string;
  payrollRun: { id: string; runNumber: number; period: { periodKey: string } } | null;
  createdBy: { name: string } | null;
  submittedBy: { name: string } | null;
  approvedBy: { name: string } | null;
  items: Array<{ id: string; amount: number | string; employee: { id: string; name: string; employeeId: string } }>;
};

export const disbursementBatchKind: RecordKind<DisbursementBatchRecord> = {
  type: "DisbursementBatch",
  back: { label: "Disbursements", href: "/payroll/disbursements" },
  queryKey: (id) => ["disbursement-batch", id],
  load: (id) => fetchJson<DisbursementBatchRecord>(`/api/disbursements/batches/${id}`),
  title: (b) => b.code,
  reference: (b) => (b.payrollRun ? `Run ${b.payrollRun.runNumber} · ${b.payrollRun.period.periodKey}` : null),
  primary: (b): RecordAction | null => {
    if (b.status === "DRAFT" || b.status === "REJECTED") {
      return { key: "submit", label: "Submit for approval", requires: [DISB_EDIT], do: { post: { url: `/api/disbursements/batches/${b.id}/submit`, done: "Batch submitted." } } };
    }
    if (b.status === "SUBMITTED") {
      return { key: "approve", label: "Approve batch", requires: [PAY_APPROVE], do: { post: { url: `/api/disbursements/batches/${b.id}/approve`, done: "Batch approved." } } };
    }
    if (b.status === "APPROVED") {
      return {
        key: "mark-paid",
        label: "Confirm paid out",
        requires: [DISB_EDIT],
        do: {
          post: {
            url: `/api/disbursements/batches/${b.id}/mark-paid`,
            body: {
              cashCustodian: b.cashCustodian || "Treasury",
              items: b.items.map((item) => ({ id: item.id, paidAmount: Number(item.amount) })),
            },
            done: "Batch marked as paid.",
            ask: {
              title: `Confirm ${b.code} paid out?`,
              body: `Marks all ${b.itemCount} recipients (${fmtMoney(Number(b.totalAmount), "USD")}) as paid.`,
              keep: "Not yet",
              go: "Mark paid",
              fill: "action",
            },
          },
        },
      };
    }
    return null;
  },
  steps: (b): RecordStep[] => {
    const order = ["DRAFT", "SUBMITTED", "APPROVED", "PAID"] as const;
    const labels = { DRAFT: "Draft", SUBMITTED: "Submitted", APPROVED: "Approved", PAID: "Paid" };
    const at = order.indexOf(b.status === "REJECTED" ? "DRAFT" : b.status);
    return order.map((s, idx) => ({
      label: labels[s],
      state: idx < at ? "done" : idx === at ? (s === "PAID" ? "done" : "now") : "todo",
    }));
  },
  chips: (b) => [{ label: titleCase(b.method), tone: "plain" }],
  figure: (b) => ({ label: "Batch total", value: fmtMoney(Number(b.totalAmount), "USD") }),
  kpis: (b) => [
    { label: "Recipients", value: String(b.itemCount), note: "employees in batch" },
    { label: "Total amount", value: fmtMoney(Number(b.totalAmount), "USD"), note: titleCase(b.method) },
    { label: "Custodian", value: b.cashCustodian || "—", note: "disbursement handler" },
    { label: "Paid on", value: day(b.cashIssuedAt), note: b.status === "PAID" ? "Disbursed" : "Pending payout" },
  ],
  tabs: [{ key: "activity", label: "Activity" }],
  rail: (b) => [
    {
      title: "Batch details",
      rows: [
        ...(b.payrollRun ? [{ key: "run", label: "Payroll run", value: "", links: [{ label: `Run ${b.payrollRun.runNumber} · ${b.payrollRun.period.periodKey}`, href: `/payroll/runs/${b.payrollRun.id}` }] }] : []),
        { key: "created", label: "Created by", value: b.createdBy?.name ?? "System" },
        { key: "approved", label: "Approved by", value: b.approvedBy?.name ?? "Waiting", muted: !b.approvedBy },
        { key: "notes", label: "Notes", value: b.notes || "—", muted: !b.notes },
      ],
    },
    {
      title: `Recipients (${b.items.length})`,
      rows: b.items.slice(0, 25).map((item) => ({
        key: item.id,
        label: item.employee.employeeId,
        value: fmtMoney(Number(item.amount), "USD"),
        mono: true,
        links: [{ label: item.employee.name, href: `/people/${item.employee.id}` }],
      })),
    },
  ],
  invalidates: [["list"], ["disbursement-batches"], ["payroll-runs"], ["payroll"]],
};

export type RosterRecord = {
  id: string;
  name: string;
  code: string | null;
  isActive: boolean;
  site: { id: string; name: string } | null;
  leader: { id: string; name: string; employeeId: string } | null;
  schedules: Array<{ id: string; date: string; shift: string }>;
  _count?: { members: number };
};

export const rosterKind: RecordKind<RosterRecord> = {
  type: "Roster",
  back: { label: "Rosters", href: "/people/rosters" },
  queryKey: (id) => ["roster-crew", id],
  load: (id) => fetchJson<RosterRecord>(`/api/people/rosters/${id}`),
  endpoint: (id) => `/api/people/rosters/${id}`,
  title: (r) => r.name,
  reference: (r) => r.code ?? null,
  chips: (r) => [
    r.isActive ? { label: "Active", tone: "ok" } : { label: "Inactive", tone: "plain" },
    ...(r.site ? [{ label: r.site.name, tone: "plain" as const }] : []),
  ],
  figure: (r) => ({ label: "Scheduled shifts", value: String(r.schedules?.length ?? 0) }),
  kpis: (r) => [
    { label: "Leader", value: r.leader?.name ?? "Unassigned", note: r.leader?.employeeId ?? "Click leader in rail to assign" },
    { label: "Site", value: r.site?.name ?? "All sites", note: "assigned location" },
    { label: "Upcoming shifts", value: String(r.schedules?.length ?? 0), note: "rostered sessions" },
    { label: "Status", value: r.isActive ? "Active" : "Inactive", note: "roster state" },
  ],
  tabs: [{ key: "activity", label: "Activity" }],
  rail: (r) => [
    {
      title: "Roster details",
      hint: true,
      rows: [
        textEdit("name", "Name", r.name, "name", ATT_EDIT),
        textEdit("code", "Code", r.code, "code", ATT_EDIT, { mono: true }),
        {
          key: "leader",
          label: "Crew leader",
          value: r.leader ? "" : "Unassigned",
          muted: !r.leader,
          ...(r.leader ? { links: [{ label: r.leader.name, href: `/people/${r.leader.id}` }] } : {}),
          edit: {
            field: "leaderEmployeeId",
            type: "auto",
            initial: r.leader?.id ?? "",
            lookup: { noun: "hr-employee", picked: r.leader ? { id: r.leader.id, label: r.leader.name } : null },
            requires: ATT_EDIT,
          },
        },
        {
          key: "site",
          label: "Site",
          value: r.site?.name ?? "All sites",
          muted: !r.site,
          edit: {
            field: "siteId",
            type: "auto",
            initial: r.site?.id ?? "",
            lookup: { noun: "hr-site", picked: r.site ? { id: r.site.id, label: r.site.name } : null },
            requires: ATT_EDIT,
          },
        },
      ],
    },
  ],
  invalidates: [["list"], ["roster-crew"]],
};

export type IncidentRecord = {
  id: string;
  title: string;
  incidentType: string;
  severity: string;
  status: string;
  incidentDate: string;
  description: string | null;
  resolutionNotes?: string | null;
  employee: { id: string; name: string; employeeId: string };
};

export const incidentKind: RecordKind<IncidentRecord> = {
  type: "HrIncident",
  back: { label: "Incidents", href: "/people/incidents" },
  queryKey: (id) => ["hr-incident", id],
  load: (id) => fetchJson<IncidentRecord>(`/api/hr/incidents/${id}`),
  endpoint: (id) => `/api/hr/incidents/${id}`,
  title: (i) => i.title,
  reference: (i) => i.employee.employeeId,
  primary: (i): RecordAction | null =>
    i.status !== "RESOLVED" && i.status !== "CLOSED"
      ? {
          key: "resolve",
          label: "Mark resolved",
          requires: [EMP_EDIT],
          do: {
            post: {
              url: `/api/hr/incidents/${i.id}`,
              method: "PATCH",
              body: { status: "RESOLVED" },
              done: "Incident marked resolved.",
            },
          },
        }
      : null,
  steps: (i): RecordStep[] => {
    const resolved = i.status === "RESOLVED" || i.status === "CLOSED";
    const review = i.status === "UNDER_REVIEW" || i.status === "IN_PROGRESS";
    return [
      { label: "Open", state: review || resolved ? "done" : "now" },
      { label: "Under review", state: resolved ? "done" : review ? "now" : "todo" },
      { label: "Resolved", state: resolved ? "done" : "todo" },
    ];
  },
  chips: (i) => [
    { label: titleCase(i.incidentType), tone: "plain" },
    { label: titleCase(i.severity), tone: i.severity === "CRITICAL" || i.severity === "HIGH" ? "bad" : "warn" },
  ],
  kpis: (i) => [
    { label: "Employee", value: i.employee.name, note: i.employee.employeeId },
    { label: "Incident date", value: day(i.incidentDate), note: titleCase(i.incidentType) },
    { label: "Severity", value: titleCase(i.severity), note: "priority level" },
    { label: "Status", value: titleCase(i.status), note: "current stage" },
  ],
  tabs: [{ key: "activity", label: "Activity" }],
  rail: (i) => [
    {
      title: "Incident details",
      hint: true,
      rows: [
        { key: "employee", label: "Employee", value: "", links: [{ label: i.employee.name, href: `/people/${i.employee.id}` }] },
        { key: "date", label: "Date", value: day(i.incidentDate), mono: true },
        { key: "desc", label: "Description", value: i.description || "—", muted: !i.description },
        textEdit("resolution", "Resolution notes", i.resolutionNotes ?? null, "resolutionNotes", EMP_EDIT),
      ],
    },
  ],
  invalidates: [["list"], ["hr-incidents"]],
};
