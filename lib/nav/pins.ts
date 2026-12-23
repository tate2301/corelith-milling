import { NAV_NODES } from "./registry";
import { resolveNavAlias } from "./match";
import { NO_PREFS, type NavPrefs } from "./prefs";

/**
 * Pins and arrangement across the registry's v3 rewrite (P9-04).
 *
 * The ids a person's arrangement names are registry ids, kept in this browser
 * (`corelith.nav.v1:<workspace>`). Phase 2 rewrote the registry — a row keeps
 * its destination but not always its id (`onhand` became the `stock` node's
 * `stock-onhand` view; Money became Finance) — so an arrangement saved before
 * the rewrite names ids that no longer exist, and its pins would silently
 * vanish.
 *
 * `migratePrefs` maps the old ids onto the rows that hold the same addresses
 * now, and a pinned page's old address through the alias resolver. An id or
 * address whose destination dissolved (the retail insights views became one
 * Insights view; a cost tracker became part of Activities) maps to the row
 * that took it in; nothing maps to a row that does not exist. Storage itself
 * is never rewritten: the migration runs on read, so the saved arrangement
 * keeps working whatever wrote it.
 */

/**
 * The old registry's ids onto the v3 rows that hold the same addresses. The
 * v3 ids live in `lib/nav/registry.ts`; the old ones in the phase-1 registry
 * this migration grew out of.
 */
const V2_TO_V3: Record<string, string> = {
  // Stock and buying: the On hand row became the Stock node, its views under it.
  onhand: "stock",
  movements: "stock-movements",
  counts: "stock-counts",
  transfers: "stock-transfers",
  empties: "stock-empties",
  suppliers: "buy-suppliers",
  // Money became Finance.
  money: "finance",
  // The workshop: Overview became the Assets node, Machinery and vehicles its view.
  "assets-home": "assets",
  equipment: "assets-equip",
  // CRM: Activities took Projects, Visits and the cost tracker; Performance took Team.
  projects: "activities",
  "proj-all": "activities",
  "proj-jobs": "act-jobs",
  visits: "act-calendar",
  "crm-cost": "activities",
  "crm-team": "performance",
  "team-all": "performance",
  "team-me": "perf-me",
  // The register's tasks became My work's.
  tasks: "work-tasks",
  "tasks-all": "work-tasks",
  "tasks-follow": "work-tasks",
  "cost-daily": "work-daily",
  // People: Time and attendance took rosters and time off; Directory is the directory.
  rosters: "att-rosters",
  timeoff: "att-leave",
  "leave-req": "att-leave",
  "people-c": "cust-contacts",
  // Pay runs became the Pay runs node; History keeps the decided approvals.
  "pay-runs": "payruns",
  payroll: "payruns",
  approvals: "history",
  // Gold: the exceptions are one node; Production took the shift and plant reports.
  "gold-exc": "exceptions",
  shiftrep: "prod-shift",
  plantrep: "prod-plant",
  // Books' reports and the insights that fed them.
  bledger: "bl-journals",
  bclose: "bc-check",
  "bs-cust": "cust-list",
  "bsp-orders": "buy-orders",
  "bsp-sup": "buy-suppliers",
  // Reports: one node, one Insights view where the retail insights were seven.
  "retail-reports": "reports",
  "retail-insights": "rep-insights",
  "ri-sales": "rep-insights",
  "ri-profit": "rep-insights",
  "ri-products": "rep-insights",
  "ri-stock": "rep-insights",
  "ri-losses": "rep-insights",
  "ri-customers": "rep-insights",
  "ri-money": "rep-insights",
};

/** Every id the v3 registry draws: its rows and each row's views. */
const V3_IDS: ReadonlySet<string> = new Set(
  NAV_NODES.flatMap((node) => [node.id, ...(node.views ?? node.kids ?? []).map((view) => view.id)]),
);

/**
 * One stored id onto the row it names now. An id the v3 registry still has is
 * itself; an old one its successor; one neither registry knows is dropped —
 * an arrangement is a list of rows, and a row that does not exist was never a
 * pin.
 */
export function migrateNavId(id: string): string | null {
  const mapped = V2_TO_V3[id] ?? id;
  return V3_IDS.has(mapped) ? mapped : null;
}

/**
 * An arrangement saved before the v3 rewrite onto the rows it names now: every
 * list (pinned, hidden, folded, opened) and each group's order mapped id by id
 * — kept in the person's order, duplicates of one row collapsed to its first
 * place — and a pinned page's old address through the alias resolver. Nothing
 * else touches it: an arrangement already in v3 ids, or none at all, reads
 * back unchanged.
 */
export function migratePrefs(prefs: NavPrefs): NavPrefs {
  if (prefs === NO_PREFS) return NO_PREFS;
  const mapList = (ids: string[]): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of ids) {
      const mapped = migrateNavId(id);
      if (mapped && !seen.has(mapped)) {
        seen.add(mapped);
        out.push(mapped);
      }
    }
    return out;
  };
  const order: Record<string, string[]> = {};
  let reordered = false;
  for (const [groupId, ids] of Object.entries(prefs.order)) {
    const mapped = mapList(ids);
    if (mapped.length !== ids.length || mapped.some((id, at) => id !== ids[at])) reordered = true;
    if (mapped.length > 0) order[groupId] = mapped;
  }
  const pages = prefs.pages.map((page) => {
    const href = resolveNavAlias(page.href.split("?")[0] ?? page.href) + (page.href.includes("?") ? `?${page.href.split("?")[1]}` : "");
    return href === page.href ? page : { ...page, href };
  });
  const pinned = mapList(prefs.pinned);
  const hidden = mapList(prefs.hidden);
  // A row cannot be both pinned and in More, and the v3 ids keep that rule
  // where the old ones could have crossed it.
  return {
    ...prefs,
    pinned,
    hidden: hidden.filter((id) => !pinned.includes(id)),
    folded: mapList(prefs.folded),
    opened: mapList(prefs.opened),
    order: reordered ? order : prefs.order,
    pages,
  };
}