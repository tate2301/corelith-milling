/**
 * The navigation registry: every destination in the sidebar, once.
 *
 * Designed on the Corelith navigation canvas (design/nav/BUILD.md). Each node
 * has one home: a group, an icon from the Corelith pack and an address.
 * Products and rights never move a node; they only decide whether it shows
 * (`compose.ts`).
 *
 * `href` is where the page lives once the design is built. `live` is where it
 * lives now, first match that the person may open wins; remove it when the
 * page has moved (BUILD.md, phase 9). Nothing here gates: entitlement and
 * rights are the existing checks, asked of the address (`gate.ts`).
 */

import { registeredExtensions } from "@/extensions";
import { checkNavLayout, extensionNavGroups, mergeNavNodes } from "@/lib/extensions/registry";

export type NavIconName = string;

/** A product's own group, or one of the shared groups every workspace has. */
export type CoreNavGroupId =
  | "top"
  | "tender"
  | "crm"
  | "campus"
  | "huchu"
  | "records"
  | "stock"
  | "assets"
  | "payroll"
  | "books"
  | "people"
  | "insights"
  | "saved"
  | "foot";

/** Core's groups, and `ext.<id>` (or `ext.<id>.<key>`) for each group a registered extension owns (`lib/extensions`). */
export type NavGroupId = CoreNavGroupId | `ext.${string}`;

export type NavView = {
  id: string;
  label: string;
  icon: NavIconName;
  href: string;
  /** Names the count that rides on the row (`/api/v2/retail/nav/badges`, `/api/books/nav`). */
  badge?: string;
  /** Where the page lives today, in order of preference. */
  live?: string[];
  /**
   * The Management row this opens, by id (`lib/nav/management.ts`): an
   * extension's link into setup that lives in Management, such as Sites. It
   * shows when this person may open that row, and is drawn with ↗.
   */
  management?: string;
};

/** NavKid is retained as an alias to NavView for component and extension compatibility. */
export type NavKid = NavView;

export type NavBarAction = {
  id: string;
  label: string;
  icon: NavIconName;
  href: string;
};

export type NavNode = NavView & {
  group: NavGroupId;
  views?: NavView[];
  kids?: NavView[];
  barActions?: NavBarAction[];
};

function createNode(
  def: NavView & {
    group: NavGroupId;
    views?: NavView[];
    kids?: NavView[];
    barActions?: NavBarAction[];
  },
): NavNode {
  const views = def.views ?? def.kids;
  return {
    ...def,
    views,
    kids: views,
  };
}

/** Where a product's group stands when the workspace runs it, and the shared groups after. */
export const SHARED_GROUP_ORDER: readonly NavGroupId[] = [
  "stock",
  "books",
  "people",
  "insights",
  "saved",
];

export const PRODUCT_GROUPS: readonly NavGroupId[] = [
  "tender",
  "crm",
  "campus",
  "huchu",
  "assets",
  "payroll",
  ...extensionNavGroups(registeredExtensions).map((group) => group.id),
];

const CORE_GROUP_LABEL: Record<CoreNavGroupId, string> = {
  top: "",
  tender: "The floor",
  crm: "Sales",
  campus: "School",
  huchu: "The mine",
  records: "Records",
  stock: "Stock and buying",
  assets: "The workshop",
  payroll: "Payroll",
  books: "Finance",
  people: "Workforce",
  insights: "Reports",
  saved: "Pinned",
  foot: "Management",
};

export const GROUP_LABEL: Record<NavGroupId, string> = {
  ...CORE_GROUP_LABEL,
  ...Object.fromEntries(extensionNavGroups(registeredExtensions).map((group) => [group.id, group.label])),
};

const CORE_NAV_NODES: readonly NavNode[] = [
  // ── Top (Always) ────────────────────────────────────────────────────────
  createNode({
    id: "home",
    label: "Home",
    icon: "home",
    href: "/",
    group: "top",
  }),
  createNode({
    id: "work",
    label: "My work",
    icon: "task",
    href: "/work",
    group: "top",
    badge: "mywork",
    views: [
      { id: "work-inbox", label: "Inbox", icon: "task", href: "/work" },
      { id: "work-tasks", label: "Tasks", icon: "task", href: "/work?view=tasks", live: ["/crm/tasks", "/crm/tasks/follow-ups"] },
      { id: "work-approvals", label: "Approvals", icon: "checklist", href: "/work?view=approvals", live: ["/people/approvals"] },
      { id: "work-reminders", label: "Reminders", icon: "calendar-clock", href: "/work?view=reminders" },
      { id: "work-daily", label: "Daily reports", icon: "journal", href: "/work?view=daily", live: ["/crm/daily-reports"] },
    ],
  }),

  // ── Sales (CRM) ─────────────────────────────────────────────────────────
  createNode({
    id: "crm-overview",
    label: "Overview",
    icon: "chart-line",
    href: "/crm",
    group: "crm",
  }),
  createNode({
    id: "deals",
    label: "Pipeline",
    icon: "pipeline",
    href: "/crm/deals",
    group: "crm",
    views: [
      { id: "deals-board", label: "Board", icon: "pipeline", href: "/crm/deals" },
      { id: "deals-mine", label: "Mine", icon: "person-check", href: "/crm/deals?owner=me" },
      { id: "deals-closed", label: "Won and lost", icon: "seal-check", href: "/crm/deals?state=closed" },
    ],
  }),
  createNode({
    id: "leads",
    label: "Leads",
    icon: "lead",
    href: "/crm/leads",
    group: "crm",
    badge: "leads",
    views: [
      { id: "leads-all", label: "All leads", icon: "lead", href: "/crm/leads" },
      { id: "leads-mine", label: "Mine", icon: "person-check", href: "/crm/leads?owner=me" },
    ],
  }),
  createNode({
    id: "customers",
    label: "Customers",
    icon: "customer",
    href: "/records/customers",
    group: "crm",
    live: ["/retail/customers", "/crm/companies", "/crm/clients"],
    views: [
      { id: "cust-list", label: "Customers", icon: "customer", href: "/records/customers", live: ["/retail/customers", "/crm/companies"] },
      { id: "cust-contacts", label: "Contacts", icon: "guardian", href: "/records/contacts", live: ["/crm/people"] },
      { id: "cust-statements", label: "Statements", icon: "statement", href: "/records/statements", live: ["/books/customers"] },
    ],
  }),
  createNode({
    id: "activities",
    label: "Activities",
    icon: "calendar-check",
    href: "/crm/projects",
    group: "crm",
    views: [
      { id: "act-calendar", label: "Calendar", icon: "calendar-check", href: "/crm/appointments", badge: "visits" },
      { id: "act-projects", label: "Projects", icon: "deal", href: "/crm/projects" },
      { id: "act-jobs", label: "Jobs", icon: "job-card", href: "/crm/projects/jobs" },
    ],
  }),
  createNode({
    id: "performance",
    label: "Performance",
    icon: "employee",
    href: "/crm/reps",
    group: "crm",
    views: [
      { id: "perf-me", label: "Me", icon: "person-check", href: "/crm/reps/me" },
      { id: "perf-team", label: "Team", icon: "employee", href: "/crm/reps" },
    ],
  }),

  // ── Retail (The floor) ──────────────────────────────────────────────────
  createNode({
    id: "sales",
    label: "Sales",
    icon: "receipt",
    href: "/retail/sales",
    group: "tender",
    views: [
      { id: "sales-all", label: "All sales", icon: "receipt", href: "/retail/sales" },
      { id: "sales-held", label: "Held", icon: "sale-clock", href: "/retail/sales?state=held", badge: "held" },
      { id: "sales-refunds", label: "Refunds", icon: "refund", href: "/retail/sales?state=refunded", badge: "refunds" },
      { id: "sales-account", label: "On account", icon: "payment-clock", href: "/retail/sales?state=account" },
      { id: "sales-customers", label: "Customers", icon: "customer", href: "/records/customers", live: ["/retail/customers"] },
    ],
  }),
  createNode({
    id: "shifts",
    label: "Shifts and cash-ups",
    icon: "shift",
    href: "/retail/shifts",
    group: "tender",
    views: [
      { id: "shifts-all", label: "Shifts", icon: "shift", href: "/retail/shifts" },
      { id: "shifts-eod", label: "End of day", icon: "end-of-day", href: "/retail/shifts/end-of-day", badge: "cashups" },
      { id: "shifts-days", label: "Days", icon: "calendar", href: "/retail/shifts?view=days" },
    ],
  }),
  createNode({
    id: "laybys",
    label: "Lay-bys",
    icon: "stockroom",
    href: "/retail/laybys",
    group: "tender",
    badge: "laybys",
    views: [
      { id: "laybys-all", label: "All lay-bys", icon: "stockroom", href: "/retail/laybys" },
    ],
  }),
  createNode({
    id: "fiscal-exceptions",
    label: "Fiscal exceptions",
    icon: "alert-circle",
    href: "/retail/fiscal",
    group: "tender",
    live: ["/retail/shifts/end-of-day", "/books/fiscal"],
    views: [
      { id: "fe-open", label: "Open", icon: "alert-circle", href: "/retail/fiscal?state=open", live: ["/retail/shifts/end-of-day"] },
      { id: "fe-resolved", label: "Resolved", icon: "seal-check", href: "/retail/fiscal?state=resolved", live: ["/retail/shifts/end-of-day"] },
    ],
  }),

  // ── Schools (School) ────────────────────────────────────────────────────
  createNode({
    id: "students",
    label: "Students",
    icon: "pupil",
    href: "/schools/students",
    group: "campus",
    views: [
      { id: "st-all", label: "Students", icon: "pupil", href: "/schools/students" },
      { id: "st-apps", label: "Applications", icon: "pupil-plus", href: "/schools/students/applications" },
      { id: "st-guard", label: "Guardians", icon: "guardian", href: "/schools/students/guardians" },
      { id: "st-conduct", label: "Conduct", icon: "alert-circle", href: "/schools/students/conduct", live: ["/schools/students"] },
      { id: "st-leave", label: "Leavers", icon: "pupil-slash", href: "/schools/students/leavers" },
      { id: "st-alumni", label: "Alumni", icon: "pupil", href: "/schools/students/alumni", live: ["/schools/students"] },
    ],
  }),
  createNode({
    id: "schoolday",
    label: "School day",
    icon: "sun",
    href: "/schools/attendance",
    group: "campus",
    views: [
      { id: "sd-reg", label: "Registers", icon: "checklist", href: "/schools/attendance" },
      { id: "sd-abs", label: "Absence follow-up", icon: "alert-circle", href: "/schools/attendance/follow-up" },
      { id: "sd-cal", label: "Calendar", icon: "calendar", href: "/schools/attendance/calendar" },
      { id: "sd-tt", label: "Timetable", icon: "timetable", href: "/schools/attendance/timetable" },
    ],
  }),
  createNode({
    id: "results",
    label: "Teaching and results",
    icon: "report-card",
    href: "/schools/results",
    group: "campus",
    views: [
      { id: "rs-all", label: "Results", icon: "report-card", href: "/schools/results" },
      { id: "rs-exams", label: "Exam series", icon: "certificate", href: "/schools/results/exams" },
      { id: "rs-pub", label: "Publishing", icon: "send", href: "/schools/results/publish" },
    ],
  }),
  createNode({
    id: "boarding",
    label: "Boarding",
    icon: "bed",
    href: "/schools/boarding",
    group: "campus",
    views: [
      { id: "bd-board", label: "Bed board", icon: "bed", href: "/schools/boarding" },
      { id: "bd-roll", label: "Roll call", icon: "checklist", href: "/schools/boarding/roll-call" },
      { id: "bd-sick", label: "Sick bay", icon: "welfare", href: "/schools/boarding/sick-bay" },
    ],
  }),
  createNode({
    id: "fees",
    label: "Fees",
    icon: "fees",
    href: "/schools/finance",
    group: "campus",
    views: [
      { id: "fees-class", label: "Fees by class", icon: "fees", href: "/schools/finance" },
      { id: "fees-ledger", label: "Fee ledger", icon: "ledger", href: "/schools/finance/ledger" },
      { id: "fees-arrears", label: "Arrears and ageing", icon: "alert-circle", href: "/schools/finance/arrears" },
    ],
  }),
  createNode({
    id: "families",
    label: "Families",
    icon: "promotion",
    href: "/schools/families",
    group: "campus",
    views: [
      { id: "fm-msg", label: "Messages", icon: "mail", href: "/schools/families/messages" },
      { id: "fm-notice", label: "Notices", icon: "promotion", href: "/schools/families/notices" },
      { id: "fm-meet", label: "Parent meetings", icon: "calendar-check", href: "/schools/families/meetings" },
    ],
  }),
  createNode({
    id: "schstaff",
    label: "Staff",
    icon: "employee",
    href: "/schools/staff",
    group: "campus",
    views: [
      { id: "ss-support", label: "Support staff", icon: "employee", href: "/schools/staff" },
      { id: "ss-teach", label: "Teaching staff", icon: "teacher", href: "/schools/staff/teachers" },
    ],
  }),

  // ── Gold operations (The mine) ──────────────────────────────────────────
  createNode({
    id: "production",
    label: "Production",
    icon: "pupil-plus",
    href: "/shift-report",
    group: "huchu",
    views: [
      { id: "prod-shift", label: "Shift report", icon: "pupil-plus", href: "/shift-report" },
      { id: "prod-plant", label: "Plant report", icon: "plant", href: "/plant-report", badge: "tanks" },
      { id: "prod-downtime", label: "Downtime", icon: "downtime", href: "/shift-report?view=downtime", live: ["/shift-report"] },
    ],
  }),
  createNode({
    id: "gold",
    label: "Gold chain",
    icon: "gold-bar",
    href: "/gold",
    group: "huchu",
    views: [
      { id: "gold-pours", label: "Pours", icon: "gold-room", href: "/gold/intake/pours" },
      { id: "gold-buy", label: "Purchases", icon: "fees", href: "/gold/intake/purchases" },
      { id: "gold-disp", label: "Dispatches", icon: "dispatch", href: "/gold/transit/dispatches" },
    ],
  }),
  createNode({
    id: "settlement",
    label: "Settlements and reconciliation",
    icon: "receipt",
    href: "/gold/settlement",
    group: "huchu",
    live: ["/gold/settlement/receipts"],
    views: [
      // The boards' four views (TR-destinations): the pipeline, the payouts,
      // the reconciliation, and today's price. The pipeline is the
      // destination's own view; the old addresses stay as aliases.
      { id: "gold-settle", label: "Settlements", icon: "receipt", href: "/gold/settlement", live: ["/gold/settlement/receipts"] },
      { id: "gold-payouts", label: "Payouts", icon: "money", href: "/gold/settlement/payouts" },
      { id: "gold-reconciliation", label: "Reconciliation", icon: "transfer", href: "/gold/reconciliation" },
      { id: "gold-prices", label: "Prices", icon: "price-list", href: "/gold/prices" },
    ],
  }),
  createNode({
    id: "exceptions",
    label: "Exceptions",
    icon: "alert-circle",
    href: "/gold/exceptions",
    group: "huchu",
    views: [
      { id: "gold-exc-open", label: "Open", icon: "alert-circle", href: "/gold/exceptions" },
      { id: "gold-exc-corrections", label: "Corrections", icon: "seal-check", href: "/gold/exceptions?view=corrections", live: ["/gold/exceptions"] },
    ],
  }),

  // ── Workshop (The workshop) ─────────────────────────────────────────────
  createNode({
    id: "assets",
    label: "Assets",
    icon: "plant",
    href: "/maintenance",
    group: "assets",
    views: [
      { id: "assets-equip", label: "Machinery and vehicles", icon: "plant", href: "/maintenance/equipment" },
      { id: "assets-meters", label: "Meter readings", icon: "chart-bar", href: "/maintenance?view=meters", live: ["/maintenance"] },
      { id: "assets-history", label: "History", icon: "audit-clock", href: "/maintenance?view=history", live: ["/maintenance"] },
    ],
  }),
  createNode({
    id: "workorders",
    label: "Work orders",
    icon: "job-card",
    href: "/maintenance/work-orders",
    group: "assets",
    views: [
      { id: "wo-all", label: "All work orders", icon: "job-card", href: "/maintenance/work-orders" },
      { id: "wo-report", label: "Report breakdown", icon: "alert-circle", href: "/maintenance/work-orders?view=report", live: ["/maintenance/work-orders"] },
    ],
  }),
  createNode({
    id: "pm",
    label: "Preventive maintenance",
    icon: "calendar-clock",
    href: "/maintenance/schedule",
    group: "assets",
    views: [
      { id: "pm-calendar", label: "Calendar", icon: "calendar", href: "/maintenance/schedule" },
      { id: "pm-plans", label: "Plans", icon: "checklist", href: "/maintenance/schedule/plans" },
    ],
  }),
  createNode({
    id: "fuel",
    label: "Fuel",
    icon: "plug",
    href: "/maintenance/fuel",
    group: "assets",
    views: [
      { id: "fuel-log", label: "Fuel log", icon: "plug", href: "/maintenance/fuel" },
      { id: "fuel-usage", label: "Usage by machine", icon: "chart-bar", href: "/maintenance/fuel/usage" },
    ],
  }),
  createNode({
    id: "technicians",
    label: "Technicians",
    icon: "employee",
    href: "/maintenance/technicians",
    group: "assets",
    views: [
      { id: "tech-all", label: "All technicians", icon: "employee", href: "/maintenance/technicians" },
    ],
  }),

  // ── Payroll (Payroll) ───────────────────────────────────────────────────
  createNode({
    id: "payroll-overview",
    label: "Overview",
    icon: "chart-line",
    href: "/payroll",
    group: "payroll",
    views: [
      { id: "pay-over", label: "Overview", icon: "chart-line", href: "/payroll" },
    ],
  }),
  createNode({
    id: "payruns",
    label: "Pay runs",
    icon: "money",
    href: "/payroll/runs",
    group: "payroll",
    views: [
      { id: "pay-runs-this", label: "Runs", icon: "money", href: "/payroll/runs" },
      { id: "pay-periods", label: "Periods", icon: "calendar", href: "/payroll/periods" },
      { id: "pay-comp", label: "Compensation", icon: "fees", href: "/payroll/compensation" },
    ],
  }),
  createNode({
    id: "disbursements",
    label: "Disbursements",
    icon: "payment-check",
    href: "/payroll/disbursements",
    group: "payroll",
    views: [
      { id: "pay-disb", label: "Payout batches", icon: "payment-check", href: "/payroll/disbursements" },
      { id: "pay-arrears", label: "Outstanding arrears", icon: "fees", href: "/payroll/disbursements?tab=arrears" },
      { id: "pay-funding", label: "Finance funding", icon: "requisition-check", href: "/books/requisitions?source=payroll" },
    ],
  }),
  createNode({
    id: "statutory",
    label: "Statutory",
    icon: "seal-check",
    href: "/payroll/statutory/returns",
    group: "payroll",
    views: [
      { id: "pay-ret", label: "Returns and P2", icon: "seal-check", href: "/payroll/statutory/returns" },
    ],
  }),

  // ── Stock and buying (Shared) ───────────────────────────────────────────
  createNode({
    id: "inventory",
    label: "Inventory",
    icon: "rows",
    href: "/inventory",
    group: "stock",
    live: ["/retail/stock", "/retail/products"],
    views: [
      { id: "inv-items", label: "Items", icon: "rows", href: "/inventory?view=items", live: ["/retail/products"] },
      { id: "inv-avail", label: "Availability", icon: "stockroom", href: "/inventory?view=availability", live: ["/retail/stock"] },
      { id: "inv-movements", label: "Movements", icon: "activity", href: "/inventory?view=movements", live: ["/retail/stock/movements"] },
      { id: "inv-counts", label: "Counts", icon: "stock-take", href: "/inventory?view=counts", live: ["/retail/stock/counts"] },
    ],
  }),
  createNode({
    id: "buying",
    label: "Buying",
    icon: "purchase-order",
    href: "/buying",
    group: "stock",
    live: ["/retail/buying/orders"],
    views: [
      { id: "buy-orders", label: "Orders", icon: "purchase-order", href: "/buying?view=orders", live: ["/retail/buying/orders", "/books/orders"] },
      { id: "buy-suppliers", label: "Suppliers", icon: "dispatch", href: "/records/suppliers", live: ["/retail/buying/suppliers"] },
      { id: "buy-deliveries", label: "Receipts", icon: "dispatch", href: "/buying?view=deliveries", live: ["/retail/buying/deliveries"] },
      { id: "buy-reqs", label: "Approvals", icon: "money", href: "/buying?view=approvals", live: ["/retail/buying/requisitions"], badge: "reqs" },
    ],
  }),
  createNode({
    id: "products",
    label: "Products",
    icon: "tag",
    href: "/retail/products",
    group: "stock",
    views: [
      { id: "prod-all", label: "Items", icon: "rows", href: "/retail/products" },
      { id: "prod-cats", label: "Categories", icon: "tag", href: "/retail/products/categories" },
      { id: "prod-prices", label: "Price lists", icon: "price-list", href: "/retail/products/price-lists" },
      { id: "prod-promos", label: "Promotions", icon: "promotion", href: "/retail/products/promotions" },
      { id: "prod-bundles", label: "Bundles and packs", icon: "stockroom", href: "/retail/products/bundles" },
      { id: "prod-vouchers", label: "Vouchers", icon: "price-list", href: "/retail/products/vouchers" },
    ],
  }),
  createNode({
    id: "stock",
    label: "Stock",
    icon: "stockroom",
    href: "/retail/stock",
    group: "stock",
    badge: "low",
    views: [
      { id: "stock-onhand", label: "On hand", icon: "stockroom", href: "/retail/stock", badge: "low" },
      { id: "stock-movements", label: "Movements", icon: "activity", href: "/retail/stock/movements" },
      { id: "stock-counts", label: "Counts", icon: "stock-take", href: "/retail/stock/counts", badge: "counts" },
      { id: "stock-transfers", label: "Transfers", icon: "transfer", href: "/retail/stock/transfers" },
      { id: "stock-empties", label: "Empties", icon: "stockroom", href: "/retail/stock/empties" },
    ],
  }),

  // ── Finance (Shared) ────────────────────────────────────────────────────
  createNode({
    id: "finance",
    label: "Finance",
    icon: "money",
    href: "/books",
    group: "books",
    views: [
      { id: "fin-overview", label: "Overview", icon: "money", href: "/books" },
    ],
  }),
  createNode({
    id: "bsales",
    label: "Sales invoices",
    icon: "invoice",
    href: "/books/invoices",
    group: "books",
    views: [
      { id: "bs-inv", label: "Invoices", icon: "invoice", href: "/books/invoices", badge: "invoices" },
      { id: "bs-quotes", label: "Quotes", icon: "quote", href: "/books/quotes", badge: "quotes" },
      { id: "bs-pay", label: "Payments received", icon: "payment-clock", href: "/books/payments" },
      { id: "bs-credit", label: "Credit notes", icon: "credit-note", href: "/books/credit-notes" },
    ],
  }),
  createNode({
    id: "bspend",
    label: "Spending",
    icon: "bill",
    href: "/books/bills",
    group: "books",
    views: [
      { id: "bsp-bills", label: "Bills", icon: "bill", href: "/books/bills", badge: "bills" },
      { id: "bsp-all", label: "All spending", icon: "bill", href: "/books/expenses" },
      { id: "bsp-paid", label: "Payments made", icon: "payment-check", href: "/books/payments-made" },
      { id: "bsp-claims", label: "Claims & petty cash", icon: "receipt", href: "/books/claims" },
      { id: "bsp-reqs", label: "Requisitions", icon: "requisition-check", href: "/books/requisitions", badge: "reqs" },
    ],
  }),
  createNode({
    id: "bbank",
    label: "Bank and cash",
    icon: "bank",
    href: "/books/accounts",
    group: "books",
    views: [
      { id: "bk-acc", label: "Accounts", icon: "bank", href: "/books/accounts" },
      { id: "bk-match", label: "To match", icon: "link", href: "/books/bank", badge: "match" },
      { id: "bk-rec", label: "Reconciliations", icon: "checks", href: "/books/reconciliations" },
      { id: "bk-takings", label: "Takings", icon: "fees", href: "/books/takings" },
    ],
  }),
  createNode({
    id: "btax",
    label: "Tax",
    icon: "tax",
    href: "/books/tax",
    group: "books",
    views: [
      { id: "bt-due", label: "What's due", icon: "calendar-clock", href: "/books/tax" },
      { id: "bt-vat", label: "VAT returns", icon: "tax", href: "/books/vat" },
      { id: "bt-wh", label: "Withholding", icon: "tax", href: "/books/withholding" },
      { id: "bt-prov", label: "Provisional tax", icon: "tax", href: "/books/provisional-tax" },
      { id: "bt-fiscal", label: "Fiscal register", icon: "receipt", href: "/books/fiscal" },
    ],
  }),
  createNode({
    id: "breports",
    label: "Reports",
    icon: "chart-bar",
    href: "/books/reports",
    group: "books",
    live: ["/books/reports/built", "/books/reports/overview", "/books/journals"],
    views: [
      { id: "bc-check", label: "Month end", icon: "checklist", href: "/books/periods", live: ["/books/periods", "/books/needs-posting", "/books/rates", "/books/year-end"] },
      { id: "bl-journals", label: "Journals", icon: "journal", href: "/books/journals" },
      { id: "bl-gl", label: "General ledger", icon: "ledger", href: "/books/ledger", live: ["/books/ledger", "/books/cost-centres", "/books/posting-rules", "/books/audit"] },
      { id: "bl-tb", label: "Trial balance", icon: "chart-bar", href: "/books/trial-balance" },
      { id: "bl-fin", label: "Financial statements", icon: "chart-line", href: "/books/financials" },
      { id: "bl-chart", label: "Chart of accounts", icon: "chart-of-accounts", href: "/books/chart" },
    ],
  }),

  // ── Workforce (Shared) ──────────────────────────────────────────────────
  createNode({
    id: "people",
    label: "Staff",
    icon: "people",
    href: "/people",
    group: "people",
    views: [
      { id: "people-dir", label: "Directory", icon: "people", href: "/people" },
      { id: "people-depts", label: "Departments", icon: "department", href: "/people/departments" },
      { id: "people-grades", label: "Pay grades", icon: "job-grade", href: "/people/pay-grades" },
    ],
  }),
  createNode({
    id: "attendance",
    label: "Time and attendance",
    icon: "person-check",
    href: "/people/attendance",
    group: "people",
    views: [
      { id: "att-all", label: "Attendance", icon: "person-check", href: "/people/attendance" },
      { id: "att-rosters", label: "Rosters", icon: "calendar-check", href: "/people/rosters" },
      { id: "att-leave", label: "Time off", icon: "calendar", href: "/people/leave", badge: "leave" },
    ],
  }),
  createNode({
    id: "incidents",
    label: "Incidents",
    icon: "alert-circle",
    href: "/people/incidents",
    group: "people",
    views: [
      { id: "inc-all", label: "All incidents", icon: "alert-circle", href: "/people/incidents" },
      { id: "pay-hist-decided", label: "Approvals log", icon: "checklist", href: "/people/approvals" },
    ],
  }),

  // ── Reports (Shared) ────────────────────────────────────────────────────
  createNode({
    id: "reports",
    label: "Reports",
    icon: "chart-bar",
    href: "/reports",
    group: "insights",
    live: ["/reports", "/reports/gold-chain", "/retail/reports"],
    barActions: [
      { id: "explore", label: "Explore", icon: "explore", href: "/explore" },
      { id: "build", label: "Build", icon: "studio", href: "/build" },
    ],
    views: [
      { id: "rep-over", label: "Overview", icon: "chart-line", href: "/reports/insights" },
      { id: "rep-all", label: "All reports", icon: "quote", href: "/reports?view=all" },
      { id: "rep-yours", label: "Yours", icon: "person-check", href: "/reports?view=yours" },
      { id: "rep-shared", label: "Shared with you", icon: "guardian", href: "/reports?view=shared" },
      { id: "rep-insights", label: "Insights", icon: "chart-line", href: "/retail/insights", live: ["/retail/insights/sales", "/retail/insights/profit", "/retail/insights/products", "/retail/insights/stock", "/retail/insights/losses", "/retail/insights/customers", "/retail/insights/money"] },
    ],
  }),

  // ── Foot (Slot 8 & 9) ───────────────────────────────────────────────────
  createNode({
    id: "plans",
    label: "Plans and apps",
    icon: "marketplace",
    href: "/plans",
    group: "foot",
    views: [
      { id: "plans-over", label: "Overview", icon: "marketplace", href: "/plans" },
      { id: "plans-discover", label: "Discover", icon: "explore", href: "/plans?tab=discover", live: ["/plans"] },
      { id: "plans-invoices", label: "Invoices and orders", icon: "receipt", href: "/plans?tab=invoices", live: ["/plans"] },
      { id: "plans-checkout", label: "Checkout", icon: "cart", href: "/plans?tab=checkout", live: ["/plans"] },
    ],
  }),
  createNode({
    id: "management",
    label: "Management",
    icon: "management",
    href: "/management",
    group: "foot",
    live: ["/management/master-data", "/management/users"],
  }),
  createNode({
    id: "help",
    label: "Help",
    icon: "help",
    href: "/help",
    group: "foot",
    views: [
      { id: "help-search", label: "Search", icon: "help", href: "/help" },
    ],
  }),
];

/** Core's rows, then each registered extension's own group (`extensions/index.ts`). */
export const NAV_NODES: readonly NavNode[] = mergeNavNodes(CORE_NAV_NODES, registeredExtensions);
checkNavLayout(NAV_NODES, registeredExtensions);
