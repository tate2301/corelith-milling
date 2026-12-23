import type { ListGrant, ListSpec, ReportDefinition } from "@/lib/reports/types";

/**
 * Workforce (HR) and Payroll working lists on core's ListFrame (00-foundations 5.4).
 * Every list carries URL-synced tabs, debounced search, primary filters, sort,
 * grouping, export, multi-page selection with morphed SelectionBar, and phone cards.
 */

const EMP_VIEW: ListGrant[] = [["hr.employees", "view"]];
const EMP_EDIT: ListGrant[] = [["hr.employees", "update"]];
const EMP_CREATE: ListGrant[] = [["hr.employees", "create"]];
const ATT_VIEW: ListGrant[] = [["hr.attendance", "view"]];
const ATT_CREATE: ListGrant[] = [["hr.attendance", "create"]];
const LEAVE_VIEW: ListGrant[] = [["hr.leave", "view"]];
const LEAVE_CREATE: ListGrant[] = [["hr.leave", "create"]];
const COMP_VIEW: ListGrant[] = [["hr.compensation", "view"]];
const COMP_CREATE: ListGrant[] = [["hr.compensation", "create"]];
const PAY_VIEW: ListGrant[] = [["hr.payroll", "view"]];
const PAY_CREATE: ListGrant[] = [["hr.payroll", "create"]];
const PAY_DELETE: ListGrant[] = [["hr.payroll", "delete"]];
const DISB_VIEW: ListGrant[] = [["hr.disbursements", "view"]];
const DISB_CREATE: ListGrant[] = [["hr.disbursements", "create"]];

const def = (
  key: string,
  title: string,
  area: "Workforce" | "Payroll",
  href: string,
  featureKey: string,
  list: ListSpec,
  sort: { column: string; dir: "asc" | "desc" },
): ReportDefinition => ({
  key,
  title,
  area,
  href,
  featureKey,
  roles: ["SUPERADMIN", "MANAGER", "CLERK"],
  profiles: [],
  params: [],
  columns: list.columns,
  defaults: { sort: [sort] },
  list,
});

/* ──────────────────────────────────────────────────────────────────────────
   Workforce lists
   ────────────────────────────────────────────────────────────────────────── */

const employees: ListSpec = {
  noun: "employees",
  read: EMP_VIEW,
  search: { placeholder: "Search staff by name, ID, role or phone", keys: ["name", "employeeId", "jobTitle", "department", "phone"] },
  tabs: [
    { key: "active", label: "Active", where: [{ column: "activeKey", op: "is", value: ["yes"] }], empty: "No active staff yet." },
    { key: "incomplete", label: "Incomplete setup", where: [{ column: "activeKey", op: "is", value: ["yes"] }, { column: "readyKey", op: "is", value: ["no"] }], empty: "Every active employee has salary and payout details." },
    { key: "inactive", label: "Inactive", where: [{ column: "activeKey", op: "is", value: ["no"] }], empty: "No inactive staff." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [
    { key: "department", label: "Department", type: "choice", any: "Any department", primary: true, optionsFromLoader: true, column: "department" },
    { key: "grade", label: "Pay grade", type: "choice", any: "Any grade", primary: true, optionsFromLoader: true, column: "grade" },
    { key: "employment", label: "Employment", type: "choice", any: "Any type", optionsFromLoader: true, column: "employmentType" },
  ],
  sorts: [
    { key: "name", label: "Name A–Z", rules: [{ column: "name", dir: "asc" }] },
    { key: "code", label: "Employee ID", rules: [{ column: "employeeId", dir: "asc" }] },
    { key: "hired", label: "Newest hires", rules: [{ column: "hireDate", dir: "desc" }] },
  ],
  groups: ["department", "grade", "employmentType"],
  columns: [
    { key: "employeeId", label: "ID", kind: "code", cell: "mono", width: "104px", align: "start", priority: 1 },
    { key: "name", label: "Employee", kind: "text", cell: "link", width: "minmax(180px,1.5fr)", align: "start", priority: 1 },
    { key: "jobTitle", label: "Role", kind: "text", cell: "text", width: "minmax(140px,1.1fr)", align: "start", priority: 1 },
    { key: "department", label: "Department", kind: "text", cell: "muted", width: "136px", align: "start", priority: 2 },
    { key: "grade", label: "Pay grade", kind: "text", cell: "muted", width: "120px", align: "start", priority: 2 },
    { key: "salaryDisplay", label: "Monthly pay", kind: "text", cell: "mono", width: "160px", align: "end", priority: 1 },
    { key: "payoutState", label: "Payday", kind: "status", cell: "state", tones: { Ready: "ok", "Missing payout": "warn", "No salary": "bad", Inactive: "hollow" }, width: "130px", align: "start", priority: 2 },
    { key: "employmentType", label: "Type", kind: "text", cell: "muted", hidden: true, width: "110px", align: "start", priority: 3 },
    { key: "phone", label: "Phone", kind: "phone", cell: "mono", hidden: true, width: "130px", align: "start", priority: 3 },
    { key: "hireDate", label: "Hired", kind: "date", cell: "date", hidden: true, width: "116px", align: "end", priority: 3 },
  ],
  rowHref: "/people/{id}",
  rowMenu: [
    { key: "salary", label: "Adjust salary", requires: COMP_CREATE, do: { sheet: "hr-compensation" } },
    { key: "edit", label: "Edit details", requires: EMP_EDIT, do: { sheet: "hr-employee" } },
  ],
  bulk: [{ key: "export" }],
  primary: { label: "Add employee", icon: "plus", requires: EMP_CREATE, sheet: "hr-employee" },
  card: { title: "name", badge: "payoutState", figure: "salaryDisplay", meta: "{employeeId} · {jobTitle}", metaMono: ["employeeId"], meta2: "{department}" },
  empty: {
    icon: "Users",
    title: "No staff in the directory yet",
    line: "Add your first employee with their department, pay grade, salary, and payout details.",
    primary: { label: "Add employee", sheet: "hr-employee", requires: EMP_CREATE },
  },
};

const departments: ListSpec = {
  noun: "departments",
  read: EMP_VIEW,
  search: { placeholder: "Search departments", keys: ["name", "code"] },
  tabs: [
    { key: "active", label: "Active", where: [{ column: "activeKey", op: "is", value: ["yes"] }], empty: "No active departments yet." },
    { key: "inactive", label: "Inactive", where: [{ column: "activeKey", op: "is", value: ["no"] }], empty: "No inactive departments." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [],
  sorts: [
    { key: "name", label: "Name A–Z", rules: [{ column: "name", dir: "asc" }] },
    { key: "headcount", label: "Most staff", rules: [{ column: "staffCount", dir: "desc" }] },
  ],
  columns: [
    { key: "code", label: "Code", kind: "code", cell: "mono", width: "110px", align: "start", priority: 1 },
    { key: "name", label: "Department", kind: "text", cell: "link", width: "minmax(200px,1.8fr)", align: "start", priority: 1 },
    { key: "staffCount", label: "Staff", kind: "number", cell: "num", total: "sum", width: "100px", align: "end", priority: 1 },
    { key: "state", label: "Status", kind: "status", cell: "state", tones: { Active: "ok", Inactive: "hollow" }, width: "110px", align: "start", priority: 2 },
  ],
  rowHref: "/people?department={name}",
  rowMenu: [
    { key: "edit", label: "Edit department", requires: EMP_EDIT, do: { sheet: "hr-department" } },
  ],
  bulk: [{ key: "export" }],
  primary: { label: "New department", icon: "plus", requires: EMP_CREATE, sheet: "hr-department" },
  card: { title: "name", badge: "state", figure: "staffLabel", meta: "{code}", metaMono: ["code"] },
  empty: {
    icon: "Buildings",
    title: "No departments yet",
    line: "Group staff into departments to organise approvals, rosters, and payroll reporting.",
    primary: { label: "New department", sheet: "hr-department", requires: EMP_CREATE },
  },
};

const payGrades: ListSpec = {
  noun: "pay grades",
  read: EMP_VIEW,
  search: { placeholder: "Search pay grades", keys: ["name", "code"] },
  tabs: [
    { key: "active", label: "Active", where: [{ column: "activeKey", op: "is", value: ["yes"] }], empty: "No active pay grades yet." },
    { key: "inactive", label: "Inactive", where: [{ column: "activeKey", op: "is", value: ["no"] }], empty: "No inactive pay grades." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [],
  sorts: [
    { key: "rank", label: "Rank", rules: [{ column: "rank", dir: "asc" }, { column: "name", dir: "asc" }] },
    { key: "name", label: "Name A–Z", rules: [{ column: "name", dir: "asc" }] },
  ],
  columns: [
    { key: "code", label: "Code", kind: "code", cell: "mono", width: "110px", align: "start", priority: 1 },
    { key: "name", label: "Pay grade", kind: "text", cell: "link", width: "minmax(200px,1.8fr)", align: "start", priority: 1 },
    { key: "rank", label: "Rank", kind: "number", cell: "num", width: "90px", align: "end", priority: 1 },
    { key: "staffCount", label: "Staff", kind: "number", cell: "num", total: "sum", width: "100px", align: "end", priority: 1 },
    { key: "state", label: "Status", kind: "status", cell: "state", tones: { Active: "ok", Inactive: "hollow" }, width: "110px", align: "start", priority: 2 },
  ],
  rowHref: "/people?grade={name}",
  rowMenu: [
    { key: "edit", label: "Edit pay grade", requires: EMP_EDIT, do: { sheet: "hr-pay-grade" } },
  ],
  bulk: [{ key: "export" }],
  primary: { label: "New pay grade", icon: "plus", requires: EMP_CREATE, sheet: "hr-pay-grade" },
  card: { title: "name", badge: "state", figure: "staffLabel", meta: "{code} · Rank {rank}", metaMono: ["code"] },
  empty: {
    icon: "Tag",
    title: "No pay grades yet",
    line: "Define pay grades and ranks to keep salaries structured across roles.",
    primary: { label: "New pay grade", sheet: "hr-pay-grade", requires: EMP_CREATE },
  },
};

const attendance: ListSpec = {
  noun: "attendance records",
  read: ATT_VIEW,
  search: { placeholder: "Search attendance by employee or notes", keys: ["employee", "employeeId", "shift", "notes"] },
  tabs: [
    { key: "all", label: "All", where: [], empty: "No attendance recorded yet." },
    { key: "overtime", label: "With overtime", where: [{ column: "hasOvertime", op: "is", value: ["yes"] }], empty: "No overtime logged." },
    { key: "exceptions", label: "Absent / Late", where: [{ column: "statusKey", op: "is", value: ["ABSENT", "LATE", "HALF_DAY"] }], empty: "No absences or late arrivals." },
  ],
  filters: [
    { key: "employee", type: "parent", column: "employeeIdKey" },
    { key: "status", label: "Status", type: "choice", any: "Any status", primary: true, optionsFromLoader: true, column: "status" },
    { key: "shift", label: "Shift", type: "choice", any: "Any shift", primary: true, optionsFromLoader: true, column: "shift" },
  ],
  sorts: [
    { key: "newest", label: "Newest first", rules: [{ column: "date", dir: "desc" }] },
    { key: "employee", label: "Employee", rules: [{ column: "employee", dir: "asc" }, { column: "date", dir: "desc" }] },
  ],
  groups: ["status", "shift"],
  columns: [
    { key: "date", label: "Date", kind: "date", cell: "date", width: "116px", align: "start", priority: 1 },
    { key: "employee", label: "Employee", kind: "text", cell: "link", width: "minmax(170px,1.4fr)", align: "start", priority: 1 },
    { key: "employeeId", label: "ID", kind: "code", cell: "mono", width: "100px", align: "start", priority: 2 },
    { key: "shift", label: "Shift", kind: "text", cell: "muted", width: "110px", align: "start", priority: 2 },
    { key: "status", label: "Status", kind: "status", cell: "state", tones: { Present: "ok", Late: "warn", "Half day": "warn", Excused: "info", Absent: "bad" }, width: "116px", align: "start", priority: 1 },
    { key: "overtime", label: "Overtime, h", kind: "number", cell: "num", total: "sum", width: "110px", align: "end", priority: 2 },
    { key: "notes", label: "Notes", kind: "text", cell: "muted", width: "minmax(160px,1.4fr)", align: "start", priority: 3 },
  ],
  rowHref: "/people/{employeeIdKey}",
  bulk: [{ key: "export" }],
  primary: { label: "Mark attendance", icon: "plus", requires: ATT_CREATE, sheet: "hr-attendance" },
  card: { title: "employee", badge: "status", figure: "overtimeLabel", meta: "{dateText} · {shift}", metaMono: ["dateText"] },
  empty: {
    icon: "UserCheck",
    title: "No attendance recorded yet",
    line: "Mark daily attendance and overtime so payroll picks up hours automatically.",
    primary: { label: "Mark attendance", sheet: "hr-attendance", requires: ATT_CREATE },
  },
};

const rosters: ListSpec = {
  noun: "rosters",
  read: ATT_VIEW,
  search: { placeholder: "Search rosters by name, code or leader", keys: ["name", "code", "leader", "site"] },
  tabs: [
    { key: "active", label: "Active", where: [{ column: "activeKey", op: "is", value: ["yes"] }], empty: "No active rosters yet." },
    { key: "inactive", label: "Inactive", where: [{ column: "activeKey", op: "is", value: ["no"] }], empty: "No inactive rosters." },
  ],
  filters: [
    { key: "site", label: "Site", type: "choice", any: "Any site", primary: true, optionsFromLoader: true, column: "site" },
  ],
  sorts: [
    { key: "name", label: "Name A–Z", rules: [{ column: "name", dir: "asc" }] },
    { key: "members", label: "Most members", rules: [{ column: "memberCount", dir: "desc" }] },
  ],
  columns: [
    { key: "code", label: "Code", kind: "code", cell: "mono", width: "100px", align: "start", priority: 1 },
    { key: "name", label: "Roster / Crew", kind: "text", cell: "link", width: "minmax(180px,1.5fr)", align: "start", priority: 1 },
    { key: "leader", label: "Leader", kind: "text", cell: "text", width: "160px", align: "start", priority: 2 },
    { key: "site", label: "Site", kind: "text", cell: "muted", width: "140px", align: "start", priority: 2 },
    { key: "memberCount", label: "Members", kind: "number", cell: "num", total: "sum", width: "100px", align: "end", priority: 1 },
    { key: "state", label: "Status", kind: "status", cell: "state", tones: { Active: "ok", Inactive: "hollow" }, width: "100px", align: "start", priority: 2 },
  ],
  rowHref: "/people/rosters/{id}",
  bulk: [{ key: "export" }],
  primary: { label: "New roster", icon: "plus", requires: ATT_CREATE, sheet: "hr-roster" },
  card: { title: "name", badge: "state", figure: "memberLabel", meta: "{code} · {leader}", metaMono: ["code"] },
  empty: {
    icon: "Users",
    title: "No rosters yet",
    line: "Create shift groups or crews to schedule teams and assign leaders.",
    primary: { label: "New roster", sheet: "hr-roster", requires: ATT_CREATE },
  },
};

const leaveRequests: ListSpec = {
  noun: "leave requests",
  read: LEAVE_VIEW,
  search: { placeholder: "Search time off by employee, type or reason", keys: ["employee", "leaveType", "reason"] },
  tabs: [
    { key: "pending", label: "Pending", where: [{ column: "statusKey", op: "is", value: ["SUBMITTED", "PENDING", "DRAFT"] }], empty: "No pending leave requests." },
    { key: "approved", label: "Approved", where: [{ column: "statusKey", op: "is", value: ["APPROVED"] }], empty: "No approved leave yet." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [
    { key: "employee", type: "parent", column: "employeeIdKey" },
    { key: "leaveType", label: "Type", type: "choice", any: "Any type", primary: true, optionsFromLoader: true, column: "leaveType" },
  ],
  sorts: [
    { key: "start", label: "Start date", rules: [{ column: "startDate", dir: "desc" }] },
    { key: "employee", label: "Employee", rules: [{ column: "employee", dir: "asc" }] },
  ],
  groups: ["leaveType", "status"],
  columns: [
    { key: "employee", label: "Employee", kind: "text", cell: "link", width: "minmax(170px,1.4fr)", align: "start", priority: 1 },
    { key: "leaveType", label: "Leave type", kind: "text", cell: "text", width: "140px", align: "start", priority: 1 },
    { key: "startDate", label: "From", kind: "date", cell: "date", width: "110px", align: "start", priority: 1 },
    { key: "endDate", label: "To", kind: "date", cell: "date", width: "110px", align: "start", priority: 2 },
    { key: "days", label: "Days", kind: "number", cell: "num", total: "sum", width: "80px", align: "end", priority: 1 },
    { key: "status", label: "Status", kind: "status", cell: "state", tones: { Approved: "ok", Pending: "warn", Submitted: "warn", Draft: "hollow", Rejected: "bad" }, width: "116px", align: "start", priority: 1 },
    { key: "reason", label: "Reason", kind: "text", cell: "muted", width: "minmax(160px,1.4fr)", align: "start", priority: 3 },
  ],
  rowHref: "/people/{employeeIdKey}",
  bulk: [{ key: "export" }],
  primary: { label: "Record leave", icon: "plus", requires: LEAVE_CREATE, sheet: "hr-leave" },
  card: { title: "employee", badge: "status", figure: "daysLabel", meta: "{leaveType} · {rangeText}" },
  empty: {
    icon: "Calendar",
    title: "No leave requests yet",
    line: "Record annual, sick, or unpaid leave here. Unpaid leave feeds straight into payroll.",
    primary: { label: "Record leave", sheet: "hr-leave", requires: LEAVE_CREATE },
  },
};

const incidents: ListSpec = {
  noun: "incidents",
  read: EMP_VIEW,
  search: { placeholder: "Search incidents by title, employee or type", keys: ["title", "employee", "incidentType"] },
  tabs: [
    { key: "open", label: "Open", where: [{ column: "statusKey", op: "is", value: ["OPEN", "UNDER_REVIEW", "IN_PROGRESS"] }], empty: "No open incidents." },
    { key: "resolved", label: "Resolved", where: [{ column: "statusKey", op: "is", value: ["RESOLVED", "CLOSED"] }], empty: "No resolved incidents." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [
    { key: "employee", type: "parent", column: "employeeIdKey" },
    { key: "severity", label: "Severity", type: "choice", any: "Any severity", primary: true, optionsFromLoader: true, column: "severity" },
  ],
  sorts: [
    { key: "newest", label: "Newest first", rules: [{ column: "incidentDate", dir: "desc" }] },
  ],
  columns: [
    { key: "incidentDate", label: "Date", kind: "date", cell: "date", width: "112px", align: "start", priority: 1 },
    { key: "title", label: "Incident", kind: "text", cell: "link", width: "minmax(200px,1.6fr)", align: "start", priority: 1 },
    { key: "employee", label: "Employee", kind: "text", cell: "text", width: "160px", align: "start", priority: 1 },
    { key: "incidentType", label: "Category", kind: "text", cell: "muted", width: "130px", align: "start", priority: 2 },
    { key: "severity", label: "Severity", kind: "status", cell: "dot", tones: { Critical: "bad", High: "bad", Medium: "warn", Low: "info" }, width: "110px", align: "start", priority: 2 },
    { key: "status", label: "Status", kind: "status", cell: "state", tones: { Open: "warn", "Under review": "info", Resolved: "ok", Closed: "ok" }, width: "120px", align: "start", priority: 1 },
  ],
  rowHref: "/people/incidents/{id}",
  bulk: [{ key: "export" }],
  primary: { label: "Log incident", icon: "plus", requires: EMP_CREATE, sheet: "hr-incident" },
  card: { title: "title", badge: "status", figure: "severity", meta: "{employee} · {dateText}" },
  empty: {
    icon: "AlertCircle",
    title: "No workforce incidents",
    line: "Disciplinary notes, safety incidents, and grievances are tracked here.",
    primary: { label: "Log incident", sheet: "hr-incident", requires: EMP_CREATE },
  },
};

const approvals: ListSpec = {
  noun: "approval records",
  read: EMP_VIEW,
  search: { placeholder: "Search approvals by actor, type or note", keys: ["actor", "targetType", "action", "comment"] },
  tabs: [
    { key: "all", label: "All", where: [], empty: "No approval actions recorded yet." },
    { key: "approved", label: "Approved", where: [{ column: "actionKey", op: "is", value: ["APPROVED"] }] },
    { key: "rejected", label: "Rejected", where: [{ column: "actionKey", op: "is", value: ["REJECTED"] }] },
  ],
  filters: [
    { key: "targetType", label: "Subject", type: "choice", any: "Any subject", primary: true, optionsFromLoader: true, column: "targetType" },
  ],
  sorts: [
    { key: "newest", label: "Newest first", rules: [{ column: "createdAt", dir: "desc" }] },
  ],
  columns: [
    { key: "createdAt", label: "When", kind: "date", cell: "date", width: "130px", align: "start", priority: 1 },
    { key: "targetType", label: "Subject", kind: "text", cell: "text", width: "160px", align: "start", priority: 1 },
    { key: "action", label: "Decision", kind: "status", cell: "state", tones: { Approved: "ok", Submitted: "info", Rejected: "bad", Cancelled: "hollow" }, width: "120px", align: "start", priority: 1 },
    { key: "actor", label: "By", kind: "text", cell: "text", width: "160px", align: "start", priority: 1 },
    { key: "comment", label: "Note", kind: "text", cell: "muted", width: "minmax(200px,1.6fr)", align: "start", priority: 2 },
  ],
  rowHref: "/people/approvals",
  bulk: [{ key: "export" }],
  card: { title: "targetType", badge: "action", figure: "dateText", meta: "{actor}", meta2: "{comment}" },
  empty: {
    icon: "Check",
    title: "No decided approvals yet",
    line: "Every payroll run, compensation change, leave decision, and disbursement approval is logged here.",
  },
};

/* ──────────────────────────────────────────────────────────────────────────
   Payroll lists
   ────────────────────────────────────────────────────────────────────────── */

const payrollPeriods: ListSpec = {
  noun: "payroll periods",
  read: PAY_VIEW,
  search: { placeholder: "Search periods by month or notes", keys: ["periodKey", "cycle", "notes"] },
  tabs: [
    { key: "open", label: "Open", where: [{ column: "statusKey", op: "isNot", value: ["CLOSED"] }], empty: "No open payroll periods." },
    { key: "closed", label: "Closed", where: [{ column: "statusKey", op: "is", value: ["CLOSED"] }], empty: "No closed periods yet." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [
    { key: "cycle", label: "Cycle", type: "choice", any: "Any cycle", primary: true, optionsFromLoader: true, column: "cycle" },
  ],
  sorts: [
    { key: "newest", label: "Newest first", rules: [{ column: "startDate", dir: "desc" }] },
    { key: "oldest", label: "Oldest first", rules: [{ column: "startDate", dir: "asc" }] },
  ],
  columns: [
    { key: "periodKey", label: "Period", kind: "code", cell: "link", width: "130px", align: "start", priority: 1 },
    { key: "cycle", label: "Cycle", kind: "text", cell: "muted", width: "110px", align: "start", priority: 2 },
    { key: "covers", label: "Covers", kind: "text", cell: "mono", width: "minmax(180px,1.4fr)", align: "start", priority: 1 },
    { key: "dueDate", label: "Payday", kind: "date", cell: "date", width: "120px", align: "end", priority: 2 },
    { key: "runsCount", label: "Runs", kind: "number", cell: "num", total: "sum", width: "80px", align: "end", priority: 2 },
    { key: "status", label: "Status", kind: "status", cell: "state", tones: { Open: "ok", Submitted: "info", Approved: "info", Processing: "info", Closed: "hollow" }, width: "110px", align: "start", priority: 1 },
    { key: "startDate", label: "Start date", kind: "date", cell: "date", hidden: true, width: "110px", align: "end", priority: 3 },
  ],
  rowHref: "/payroll/periods/{id}",
  rowMenu: [
    {
      key: "run",
      label: "Run payroll",
      requires: PAY_CREATE,
      when: [{ column: "statusKey", op: "isNot", value: ["CLOSED"] }],
      do: { sheet: "payroll-run-new", with: { period: "{id}" } },
    },
    {
      key: "delete",
      label: "Delete period",
      tone: "bad",
      requires: PAY_DELETE,
      when: [{ column: "deletable", op: "is", value: ["yes"] }],
      do: {
        endpoint: "/api/payroll/periods/bulk-delete",
        confirm: {
          title: "Delete period {periodKey}?",
          body: "Any draft payroll runs inside this period will also be removed. Approved, posted, or closed periods are never deleted.",
          confirm: "Delete period",
          tone: "bad",
        },
      },
    },
  ],
  bulk: [
    {
      key: "bulk-delete",
      label: "Delete selected",
      tone: "bad",
      requires: PAY_DELETE,
      do: {
        endpoint: "/api/payroll/periods/bulk-delete",
        confirm: {
          title: "Delete selected payroll periods?",
          body: "Open periods and their draft runs will be permanently removed. Any closed period or period with a submitted/approved/posted run will be skipped automatically.",
          confirm: "Delete periods",
          tone: "bad",
        },
      },
    },
    { key: "export" },
  ],
  primary: { label: "New period", icon: "plus", requires: PAY_CREATE, sheet: "payroll-period" },
  card: { title: "periodKey", badge: "status", figure: "runsLabel", meta: "{cycle} · {covers}" },
  empty: {
    icon: "Calendar",
    title: "No payroll periods yet",
    line: "Create a monthly or fortnightly payroll period to calculate and approve staff pay.",
    primary: { label: "New period", sheet: "payroll-period", requires: PAY_CREATE },
  },
};

const payrollRuns: ListSpec = {
  noun: "payroll runs",
  read: PAY_VIEW,
  search: { placeholder: "Search runs by period, number or preparer", keys: ["runLabel", "periodKey", "preparedBy"] },
  tabs: [
    { key: "pending", label: "Draft & to approve", where: [{ column: "statusKey", op: "is", value: ["DRAFT", "SUBMITTED", "REJECTED"] }], empty: "No runs waiting for submission or approval." },
    { key: "approved", label: "Approved & posted", where: [{ column: "statusKey", op: "is", value: ["APPROVED", "POSTED"] }], empty: "No approved runs yet." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [
    { key: "period", type: "parent", column: "periodId" },
    { key: "status", label: "Status", type: "choice", any: "Any status", primary: true, optionsFromLoader: true, column: "status" },
  ],
  sorts: [
    { key: "newest", label: "Newest first", rules: [{ column: "createdAt", dir: "desc" }] },
    { key: "period", label: "Period", rules: [{ column: "periodKey", dir: "desc" }, { column: "runNumber", dir: "desc" }] },
  ],
  groups: ["periodKey", "status"],
  columns: [
    { key: "runLabel", label: "Run", kind: "text", cell: "link", width: "minmax(160px,1.3fr)", align: "start", priority: 1 },
    { key: "periodKey", label: "Period", kind: "code", cell: "mono", width: "100px", align: "start", priority: 1 },
    { key: "staffCount", label: "Staff", kind: "number", cell: "num", width: "76px", align: "end", priority: 2 },
    { key: "usdNet", label: "USD net", kind: "money", cell: "money", currency: "USD", total: "sum", width: "126px", align: "end", priority: 1 },
    { key: "zwgNet", label: "ZiG net", kind: "money", cell: "money", currency: "ZWG", total: "sum", width: "126px", align: "end", priority: 2 },
    { key: "preparedBy", label: "Prepared by", kind: "text", cell: "muted", width: "150px", align: "start", priority: 2 },
    { key: "status", label: "Status", kind: "status", cell: "state", tones: { Draft: "hollow", "Waiting approval": "warn", Approved: "info", Posted: "ok", Rejected: "bad" }, width: "140px", align: "start", priority: 1 },
    { key: "createdAt", label: "Created", kind: "date", cell: "date", hidden: true, width: "116px", align: "end", priority: 3 },
  ],
  rowHref: "/payroll/runs/{id}",
  bulk: [{ key: "export" }],
  primary: { label: "Pay people for this month", icon: "plus", requires: PAY_CREATE, sheet: "payroll-run-new" },
  card: { title: "runLabel", badge: "status", figure: "netDisplay", meta: "{preparedBy} · {staffCount} staff" },
  empty: {
    icon: "Coins",
    title: "No payroll runs yet",
    line: "Generate a payroll run for an open period to calculate PAYE, NSSA, and net pay.",
    primary: { label: "Pay people for this month", sheet: "payroll-run-new", requires: PAY_CREATE },
  },
};

const payrollRunLines: ListSpec = {
  noun: "payslip lines",
  read: PAY_VIEW,
  search: { placeholder: "Search payslips by employee or period", keys: ["employee", "employeeId", "periodKey"] },
  filters: [
    { key: "run", type: "parent", column: "runId" },
    { key: "employee", type: "parent", column: "employeeIdKey" },
    { key: "currency", label: "Currency", type: "choice", any: "Any", primary: true, optionsFromLoader: true, column: "currency" },
  ],
  sorts: [
    { key: "employee", label: "Employee", rules: [{ column: "employee", dir: "asc" }] },
    { key: "period", label: "Period", rules: [{ column: "periodKey", dir: "desc" }] },
  ],
  columns: [
    { key: "employee", label: "Employee", kind: "text", cell: "link", width: "minmax(170px,1.5fr)", align: "start", priority: 1 },
    { key: "employeeId", label: "ID", kind: "code", cell: "mono", width: "96px", align: "start", priority: 2 },
    { key: "periodKey", label: "Period", kind: "code", cell: "mono", width: "96px", align: "start", priority: 2 },
    { key: "currency", label: "Cur", kind: "code", cell: "mono", width: "64px", align: "start", priority: 2 },
    { key: "basic", label: "Basic", kind: "text", cell: "mono", width: "110px", align: "end", priority: 2 },
    { key: "extras", label: "Extras", kind: "text", cell: "mono", width: "100px", align: "end", priority: 3 },
    { key: "deductions", label: "Deductions", kind: "text", cell: "mono", width: "116px", align: "end", priority: 2 },
    { key: "net", label: "Net pay", kind: "text", cell: "mono", strong: true, width: "120px", align: "end", priority: 1 },
  ],
  rowHref: "/api/payroll/payslips/{id}/pdf",
  rowMenu: [
    { key: "pdf", label: "Download payslip PDF", requires: PAY_VIEW, do: { href: "/api/payroll/payslips/{id}/pdf" } },
    { key: "employee", label: "Open employee", requires: EMP_VIEW, do: { href: "/people/{employeeIdKey}" } },
    { key: "run", label: "Open run", requires: PAY_VIEW, do: { href: "/payroll/runs/{runId}" } },
  ],
  bulk: [{ key: "export" }],
  card: { title: "employee", figure: "net", meta: "{periodKey} · {currency}", metaMono: ["periodKey", "currency"] },
  empty: { icon: "FileText", title: "No payslips recorded yet", line: "Payslip lines appear here once a payroll run is calculated." },
};

const payrollRunAdjustments: ListSpec = {
  noun: "adjustments",
  read: PAY_VIEW,
  search: { placeholder: "Search adjustments", keys: ["employee", "reason"] },
  filters: [{ key: "run", type: "parent", column: "runId" }],
  sorts: [{ key: "newest", label: "Newest first", rules: [{ column: "createdAt", dir: "desc" }] }],
  columns: [
    { key: "employee", label: "Employee", kind: "text", cell: "text", strong: true, width: "minmax(160px,1.3fr)", align: "start", priority: 1 },
    { key: "reason", label: "Reason", kind: "text", cell: "text", width: "minmax(200px,1.8fr)", align: "start", priority: 1 },
    { key: "amountDelta", label: "Amount", kind: "money", cell: "money", currency: "USD", total: "sum", width: "120px", align: "end", priority: 1 },
    { key: "status", label: "Status", kind: "status", cell: "state", tones: { Approved: "ok", Draft: "hollow", Pending: "warn", Rejected: "bad" }, width: "110px", align: "start", priority: 2 },
    { key: "createdAt", label: "Created", kind: "date", cell: "date", hidden: true, width: "110px", align: "end", priority: 3 },
  ],
  rowHref: "/payroll/runs/{runId}",
  bulk: [{ key: "export" }],
  card: { title: "employee", badge: "status", figure: "amountText", meta: "{reason}" },
  empty: { icon: "Sliders", title: "No ad-hoc adjustments", line: "Add bonuses, overtime corrections, or one-off deductions before submitting this run." },
};

const compensation: ListSpec = {
  noun: "salary profiles",
  read: COMP_VIEW,
  search: { placeholder: "Search salaries by employee or department", keys: ["employee", "employeeId", "department", "currency"] },
  tabs: [
    { key: "active", label: "Active salaries", where: [{ column: "tabKey", op: "is", value: ["ACTIVE"] }], empty: "No active salary profiles yet." },
    { key: "pending", label: "Pending approval", where: [{ column: "tabKey", op: "is", value: ["PENDING"] }], empty: "No salary changes waiting approval." },
    { key: "unassigned", label: "No salary set", where: [{ column: "tabKey", op: "is", value: ["UNASSIGNED"] }], empty: "Every active employee has a salary set." },
  ],
  filters: [
    { key: "currency", label: "Currency", type: "choice", any: "Any currency", primary: true, optionsFromLoader: true, column: "currency" },
    { key: "department", label: "Department", type: "choice", any: "Any department", primary: true, optionsFromLoader: true, column: "department" },
  ],
  sorts: [
    { key: "employee", label: "Employee A–Z", rules: [{ column: "employee", dir: "asc" }] },
    { key: "usd", label: "Highest USD", rules: [{ column: "usdAmount", dir: "desc" }] },
  ],
  groups: ["department", "currency"],
  columns: [
    { key: "employeeId", label: "ID", kind: "code", cell: "mono", width: "100px", align: "start", priority: 1 },
    { key: "employee", label: "Employee", kind: "text", cell: "link", width: "minmax(180px,1.5fr)", align: "start", priority: 1 },
    { key: "department", label: "Department", kind: "text", cell: "muted", width: "136px", align: "start", priority: 2 },
    { key: "usdAmount", label: "USD / mo", kind: "money", cell: "money", currency: "USD", total: "sum", width: "126px", align: "end", priority: 1 },
    { key: "zwgAmount", label: "ZiG / mo", kind: "money", cell: "money", currency: "ZWG", total: "sum", width: "126px", align: "end", priority: 1 },
    { key: "currency", label: "Mode", kind: "text", cell: "muted", width: "110px", align: "start", priority: 2 },
    { key: "status", label: "Status", kind: "status", cell: "state", tones: { Active: "ok", Pending: "warn", "Not set": "bad" }, width: "110px", align: "start", priority: 1 },
  ],
  rowHref: "/people/{employeeIdKey}",
  rowMenu: [
    { key: "adjust", label: "Set or adjust salary", requires: COMP_CREATE, do: { sheet: "hr-compensation", with: { id: "{employeeIdKey}" } } },
  ],
  bulk: [{ key: "export" }],
  primary: { label: "Set salary", icon: "plus", requires: COMP_CREATE, sheet: "hr-compensation" },
  card: { title: "employee", badge: "status", figure: "salaryDisplay", meta: "{employeeId} · {department}", metaMono: ["employeeId"] },
  empty: {
    icon: "Coins",
    title: "No salary profiles yet",
    line: "Assign USD, ZiG, or split USD + ZiG monthly salaries to your staff.",
    primary: { label: "Set salary", sheet: "hr-compensation", requires: COMP_CREATE },
  },
};

const disbursements: ListSpec = {
  noun: "disbursement batches",
  read: DISB_VIEW,
  search: { placeholder: "Search payout batches by code, run or custodian", keys: ["code", "runLabel", "method", "custodian"] },
  tabs: [
    { key: "pending", label: "Ready to pay", where: [{ column: "statusKey", op: "is", value: ["DRAFT", "SUBMITTED", "APPROVED"] }], empty: "No pending payout batches." },
    { key: "paid", label: "Paid", where: [{ column: "statusKey", op: "is", value: ["PAID"] }], empty: "No paid batches yet." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [
    { key: "run", type: "parent", column: "runId" },
    { key: "method", label: "Method", type: "choice", any: "Any method", primary: true, optionsFromLoader: true, column: "method" },
  ],
  sorts: [
    { key: "newest", label: "Newest first", rules: [{ column: "createdAt", dir: "desc" }] },
  ],
  columns: [
    { key: "code", label: "Batch", kind: "code", cell: "link", width: "130px", align: "start", priority: 1 },
    { key: "runLabel", label: "Payroll run", kind: "text", cell: "text", width: "minmax(160px,1.3fr)", align: "start", priority: 1 },
    { key: "method", label: "Method", kind: "text", cell: "muted", width: "110px", align: "start", priority: 2 },
    { key: "itemCount", label: "Staff", kind: "number", cell: "num", total: "sum", width: "80px", align: "end", priority: 2 },
    { key: "totalAmount", label: "Total", kind: "money", cell: "money", currency: "USD", total: "sum", width: "130px", align: "end", priority: 1 },
    { key: "status", label: "Status", kind: "status", cell: "state", tones: { Draft: "hollow", Submitted: "warn", Approved: "info", Paid: "ok", Rejected: "bad" }, width: "116px", align: "start", priority: 1 },
    { key: "createdAt", label: "Created", kind: "date", cell: "date", width: "116px", align: "end", priority: 2 },
  ],
  rowHref: "/payroll/disbursements/{id}",
  bulk: [{ key: "export" }],
  primary: { label: "New payout batch", icon: "plus", requires: DISB_CREATE, sheet: "payroll-disbursement" },
  card: { title: "code", badge: "status", figure: "totalText", meta: "{runLabel} · {method}" },
  empty: {
    icon: "Wallet",
    title: "No payout batches yet",
    line: "Once a payroll run is approved, generate a bank, mobile money, or cash payout batch here.",
    primary: { label: "New payout batch", sheet: "payroll-disbursement", requires: DISB_CREATE },
  },
};

export const HR_LISTS: ReportDefinition[] = [
  def("hr-employees", "Staff", "Workforce", "/people", "hr.employees", employees, { column: "name", dir: "asc" }),
  def("hr-departments", "Departments", "Workforce", "/people/departments", "hr.employees", departments, { column: "name", dir: "asc" }),
  def("hr-pay-grades", "Pay grades", "Workforce", "/people/pay-grades", "hr.employees", payGrades, { column: "rank", dir: "asc" }),
  def("hr-attendance", "Attendance", "Workforce", "/people/attendance", "hr.attendance", attendance, { column: "date", dir: "desc" }),
  def("hr-rosters", "Rosters", "Workforce", "/people/rosters", "hr.attendance", rosters, { column: "name", dir: "asc" }),
  def("hr-leave-requests", "Time off", "Workforce", "/people/leave", "hr.leave", leaveRequests, { column: "startDate", dir: "desc" }),
  def("hr-incidents", "Incidents", "Workforce", "/people/incidents", "hr.employees", incidents, { column: "incidentDate", dir: "desc" }),
  def("hr-approvals", "Approvals log", "Workforce", "/people/approvals", "hr.employees", approvals, { column: "createdAt", dir: "desc" }),
  def("payroll-periods", "Periods", "Payroll", "/payroll/periods", "hr.payroll", payrollPeriods, { column: "startDate", dir: "desc" }),
  def("payroll-runs", "Pay runs", "Payroll", "/payroll/runs", "hr.payroll", payrollRuns, { column: "createdAt", dir: "desc" }),
  def("payroll-run-lines", "Payslip lines", "Payroll", "/payroll/runs", "hr.payroll", payrollRunLines, { column: "employee", dir: "asc" }),
  def("payroll-run-adjustments", "Adjustments", "Payroll", "/payroll/runs", "hr.payroll", payrollRunAdjustments, { column: "createdAt", dir: "desc" }),
  def("payroll-compensation", "Compensation", "Payroll", "/payroll/compensation", "hr.compensation", compensation, { column: "employee", dir: "asc" }),
  def("payroll-disbursements", "Disbursements", "Payroll", "/payroll/disbursements", "hr.disbursements", disbursements, { column: "createdAt", dir: "desc" }),
];
