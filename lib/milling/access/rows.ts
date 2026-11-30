import { can, MILL_CAPABILITIES, type MillAccess, type MillCapability, type MillGroupCode } from "./groups";

/**
 * Which of the mill's sidebar rows each person works with (Grandmeal spec,
 * Permissions: "Every other role sees the operational side of its own work
 * and nothing more"). A row shows to anyone holding one of its capabilities
 * or in one of its groups; a row not listed shows to anyone at the mill. The
 * pages keep their own gates: this only keeps each person's sidebar to their
 * part of the work.
 */
type Rule = { caps?: MillCapability[]; groups?: MillGroupCode[] };

const OVERSEERS: MillGroupCode[] = ["MANAGEMENT", "DIRECTOR"];
const READS_REPORTS: Rule = { caps: ["plan.approve", "money.view", "exception.decide"], groups: [...OVERSEERS, "AUDITOR", "QUALITY", "SUPERVISOR"] };

export const MILL_ROW_RULES: Record<string, Rule> = {
  "/milling": { caps: ["plan.approve", "exception.decide"], groups: OVERSEERS },
  "/milling/intake": { caps: ["intake.record", "qc.record", "qc.decide"] },
  "/milling/production/runs": { caps: ["production.run"] },
  "/milling/production": { caps: ["batch.run", "batch.approve", "stage.record"] },
  "/milling/plan": { caps: ["plan.edit", "plan.approve"] },
  "/milling/shifts": { caps: ["shift.manage", "shift.approve"] },
  "/milling/packing": { caps: ["batch.run", "stage.record"] },
  "/milling/downtime": { caps: ["fault.report", "machine.release"] },
  "/milling/generator": { caps: ["fuel.record", "machine.release"] },
  "/milling/quality": { caps: ["qc.record", "qc.decide"] },
  "/milling/marketing": { caps: ["order.log"] },
  "/milling/sales-desk": { caps: ["order.assign"] },
  "/milling/deliveries": { caps: ["delivery.manage", "delivery.own", "order.assign", "stock.move", "order.close"] },
  "/milling/rep/trip": { groups: ["SALES_REP"] },
  "/milling/gate": { caps: ["gate.approve"] },
  "/milling/close-out": { caps: ["order.close"] },
  "/milling/close-out/shortfalls": { caps: ["order.close"] },
  "/milling/trips": { caps: ["delivery.manage", "money.view"] },
  "/milling/routes": { caps: ["delivery.manage", "order.assign"] },
  "/milling/orders": { caps: ["order.log", "order.assign", "order.work", "order.close"] },
  "/milling/sellers": { caps: ["seller.manage"] },
  "/milling/sellers/trips": { caps: ["seller.manage"] },
  "/milling/exceptions": { caps: ["exception.decide"] },
  "/milling/director": { groups: OVERSEERS },
  "/milling/reports": READS_REPORTS,
  "/milling/trace": { caps: ["qc.decide", "plan.approve", "money.view"], groups: [...OVERSEERS, "AUDITOR"] },
  "/milling/audit": { caps: ["audit.read"] },
  "/milling/settings": { caps: ["settings.manage"] },
  "/milling/settings/costs": { caps: ["cost.set"] },
  "/milling/go-live": { caps: ["settings.manage"] },
  "/milling/stock": { caps: ["stock.move", "stock.count", "qc.decide"] },
  "/milling/sales": { caps: ["sale.record", "money.view"] },
  "/milling/price-lists": { caps: ["money.view"] },
  "/milling/rep": { caps: ["visit.record"] },
  "/milling/visits": { caps: ["visit.record"] },
  "/milling/surveys": { caps: ["visit.record"] },
  "/milling/collections": { caps: ["collection.record"] },
  "/milling/maintenance": { caps: ["machine.release", "fault.report"] },
};

/** The rule for an address: its own, or the nearest one above it (a report under Reports, a setting under Settings). */
export function ruleFor(href: string): Rule | null {
  let path = href.split("?")[0] ?? href;
  // Overview's rule is for Overview only; it is not the fallback for every address.
  if (path === "/milling") return MILL_ROW_RULES["/milling"]!;
  while (path.startsWith("/milling/")) {
    if (MILL_ROW_RULES[path]) return MILL_ROW_RULES[path]!;
    const cut = path.lastIndexOf("/");
    if (cut <= 0) break;
    path = path.slice(0, cut);
  }
  return null;
}

export function worksRow(access: Pick<MillAccess, "canView" | "groups" | "capabilities">, href: string): boolean {
  if (!access.canView) return false;
  // The owner holds the whole mill and sees every row, groups or not.
  if (MILL_CAPABILITIES.every((capability) => can(access, capability))) return true;
  const rule = ruleFor(href);
  if (!rule) return true;
  return (rule.caps ?? []).some((capability) => can(access, capability)) || (rule.groups ?? []).some((group) => access.groups.includes(group));
}

/** Of these mill addresses, the ones this person does not work with. */
export function rowsLeftOut(access: Pick<MillAccess, "canView" | "groups" | "capabilities">, hrefs: readonly string[]): string[] {
  return hrefs.filter((href) => href.startsWith("/milling") && !worksRow(access, href));
}
