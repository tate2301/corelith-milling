import { bestNavHref, type QueryLike } from "@/lib/nav-match";

import type { ComposedGroup } from "./compose";

export type ActiveNav = {
  nodeId: string;
  kidId: string | null;
  href: string;
  /** What the row says: the child's, when the page is a child. */
  label: string;
  /** The row's icon name (`NAV_ICONS`). */
  icon: string;
};

/**
 * Canonical aliases: map legacy, relocated, or secondary addresses to their
 * canonical destination so the sidebar highlights the right item (LG-rest.dc.html).
 */
export const NAV_ALIASES: Record<string, string> = {
  // Phase 1 canonical destinations over legacy addresses
  "/crm/tasks": "/work",
  "/crm/daily-reports": "/work",
  "/preferences/organization/billing": "/plans",
  "/management/marketplace": "/plans",
  "/retail/stock": "/inventory",
  "/retail/buying": "/buying",

  // Stores module (/stores/*, nine)
  "/stores": "/inventory",
  "/stores/inventory": "/inventory",
  "/stores/dashboard": "/inventory",
  "/stores/locations": "/inventory",
  "/stores/movements": "/inventory",
  "/stores/issue": "/inventory",
  "/stores/catalogue": "/retail/products",
  "/stores/price-lists": "/retail/products/price-lists",
  "/stores/receive": "/buying",
  "/stores/fuel": "/maintenance/fuel",
  // The Inventory destination's own views (TR-destinations): the unified
  // stock page redirects there, so the tree highlights the view's row.
  "/retail/stock/movements": "/inventory?view=movements",
  "/retail/stock/counts": "/inventory?view=counts",

  // Accounting tree (/accounting/*, eighteen)
  "/accounting": "/books",
  "/accounting/sales": "/books/invoices",
  "/accounting/receivables": "/books/customers",
  "/accounting/purchases": "/books/bills",
  "/accounting/payables": "/books/suppliers",
  "/accounting/banking": "/books/accounts",
  "/accounting/tax": "/books/tax",
  "/accounting/tax/setup": "/books/tax",
  "/accounting/fiscalisation": "/books/tax",
  "/accounting/journals": "/books/reports",
  "/accounting/trial-balance": "/books/reports",
  "/accounting/periods": "/books/reports",
  "/accounting/financial-statements": "/books/reports",
  "/accounting/financial-reports": "/books/reports",
  "/accounting/chart-of-accounts": "/books/reports",
  "/accounting/cost-centers": "/books/reports",
  "/accounting/currency": "/books/reports",
  "/accounting/posting-rules": "/books/reports",

  // CRM copies
  "/crm/invoices": "/books/invoices",
  "/crm/quotes": "/books/quotes",
  "/crm/receipts": "/books/accounts",
  "/crm/requisitions": "/buying",
  "/crm/collections": "/books/invoices",
  "/crm/forms": "/build",
  "/crm/reports": "/reports",
  "/crm/templates": "/build",
  "/crm/build": "/build",

  // Schools shortcuts & unlisted views
  "/schools/fees": "/schools/finance",
  "/schools/classes": "/management/master-data/schools/classes",
  "/schools/subjects": "/management/master-data/schools/subjects",
  "/schools/academics": "/management/master-data/schools/years",
  // The Students destination's own views (TR-destinations): the behaviour
  // log and the alumni directory serve them, so the tree highlights them.
  "/schools/conduct": "/schools/students/conduct",
  "/schools/alumni": "/schools/students/alumni",
  "/schools/boarding/welfare": "/schools/boarding",
  "/schools/conduct/pastoral": "/schools/students",
  "/schools/conduct/detention": "/schools/students",
  "/schools/conduct/merits": "/schools/students",
  // Conduct setup and the school imports are master data: the overview of it,
  // which is the parent of every school settings page.
  "/schools/conduct/setup": "/management/master-data",
  "/schools/imports": "/management/master-data",
  "/schools/library": "/schools/results",
  "/schools/documents": "/schools/students",
  "/schools/transport": "/schools/attendance",
  "/schools/homework": "/schools/results",
  "/schools/teaching/lessons": "/schools/results",
  "/schools/goals": "/schools/results",
  "/schools/teaching/resources": "/schools/results",
  "/schools/results/exams/reference": "/schools/results",
  "/schools/results/moderation": "/schools/results",
  "/schools/boarding/allocations": "/schools/boarding",
  "/schools/boarding/houses": "/schools/boarding",
  "/schools/boarding/hostels": "/schools/boarding",
  "/schools/boarding/leave": "/schools/boarding",

  // Preferences copies
  "/preferences/organization/templates": "/build",
  "/preferences/organization/reports": "/management/reports",
  "/preferences/organization/activity": "/activity",

  // Unlinked pages to their canonical destinations
  "/gold/prices": "/gold/settlement",
  // `/gold/allocations` is still a page of its own, so it resolves to itself;
  // the stale entry that pointed it at `/gold/transit` (not a page) is gone.
  "/gold/settlement/approvals": "/gold/settlement",
  "/gold/settlement/payouts": "/gold/settlement",
  // `/gold/reconciliation` is the destination's own Reconciliation view now;
  // it serves its page, so it needs no alias.
  "/gold/audit": "/gold/exceptions",
  "/retail/shifts/end-of-day/days": "/retail/shifts",
  "/retail/buying/orders/vane": "/buying",
  "/explore/templates": "/explore",
  "/maintenance/breakdown": "/maintenance/work-orders",

  // Payroll consolidations
  "/payroll/salaries": "/payroll/compensation",
  "/payroll/salaries/outstanding": "/payroll/disbursements?tab=arrears",
};

/**
 * Resolves any legacy, relocated, or secondary pathname to its canonical
 * address. If the pathname is not an alias, returns it unmodified.
 */
export function resolveNavAlias(pathname: string): string {
  if (NAV_ALIASES[pathname]) return NAV_ALIASES[pathname];
  for (const [alias, canonical] of Object.entries(NAV_ALIASES)) {
    if (pathname.startsWith(`${alias}/`)) {
      return pathname.replace(alias, canonical);
    }
  }
  return pathname;
}

/**
 * The page being looked at, as a node and, when it is one, its child. Reuses
 * the shell's matcher (longest path wins, a query beats a plain path), with
 * children offered before their parent so a child that shares its parent's
 * address (All sales, under Sales) is the one that stands for the page.
 *
 * If no direct match is found for pathname, resolves aliases from NAV_ALIASES.
 */
export function activeNav(groups: ComposedGroup[], pathname: string, query: QueryLike | null): ActiveNav | null {
  const targets: Array<{ href: string; nodeId: string; kidId: string | null; label: string; icon: string }> = [];
  for (const group of groups) {
    for (const node of group.items) {
      for (const kid of node.kids) targets.push({ href: kid.href, nodeId: node.id, kidId: kid.id, label: kid.label, icon: kid.icon });
      targets.push({ href: node.href, nodeId: node.id, kidId: null, label: node.label, icon: node.icon });
    }
  }

  // 1. Direct match on pathname
  let href = bestNavHref(targets, pathname, query);

  // 2. Fall back to alias resolution
  if (!href) {
    const aliasResolved = resolveNavAlias(pathname);
    if (aliasResolved !== pathname) {
      href = bestNavHref(targets, aliasResolved, query);
    }
  }

  const hit = href ? targets.find((target) => target.href === href) : null;
  return hit ? { nodeId: hit.nodeId, kidId: hit.kidId, href: hit.href, label: hit.label, icon: hit.icon } : null;
}
