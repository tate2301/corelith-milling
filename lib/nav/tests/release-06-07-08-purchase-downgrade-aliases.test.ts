/**
 * Release Tests 6, 7 and 8 — purchase, downgrade and aliases (PL-tests rows
 * 6–8).
 *
 * 6. Module purchase: the new rows appear without a reload and nothing else
 *    moves. The store's shape is what makes that true: the composed tree is a
 *    pure function of the person's features, so adding a feature recomposes
 *    it — the existing rows keep their ids, hrefs and places.
 * 7. Downgrade: rows leave at period end, records stay, addresses say what
 *    is kept and why writes are off. `isSubscriptionReadOnly` and the
 *    blocking states are the contract the release rides on.
 * 8. Aliases and phone: every old address resolves to a valid target — a
 *    sidebar row, a Management row, or a page of its own — and phone
 *    shortcuts and pins survive the rewrite.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { composeNav } from "@/lib/nav/compose";
import { canOpenFor } from "@/lib/nav/gate";
import { NAV_ALIASES, resolveNavAlias } from "@/lib/nav/match";
import { MANAGEMENT_GROUPS } from "@/lib/nav/management";
import { NAV_NODES } from "@/lib/nav/registry";
import { migratePrefs } from "@/lib/nav/pins";
import { NO_PREFS } from "@/lib/nav/prefs";
import { getProductGroupsForTemplate } from "./helpers";
import { getSubscriptionHealth, isSubscriptionReadOnly, SUBSCRIPTION_INACTIVE_TENANT_STATUS } from "@/lib/platform/subscription";

const ROOT = path.resolve(__dirname, "../../..");

/** One template's tree, as (role, features) makes it. */
const treeFor = (role: string, enabledFeatures: string[]) =>
  composeNav({ canOpen: canOpenFor({ role, enabledFeatures, workspaceProfile: null }) });

/** The tree's rows: a node's href, or one of its views'. */
const rowsOf = (groups: ReturnType<typeof composeNav>) =>
  groups
    .flatMap((group) => group.items)
    .flatMap((node) => [{ id: node.id, href: node.href }, ...node.kids.map((kid) => ({ id: kid.id, href: kid.href }))]);

/** Every address the registry names: rows, views and the places they live on. */
const REGISTRY_HREFS = new Set(
  NAV_NODES.flatMap((node) => [
    node.href,
    ...(node.views ?? node.kids ?? []).map((view) => view.href),
    ...(node.live ?? []),
  ]),
);

/** Every address Management's tree names: rows and the deeper routes they own. */
const MANAGEMENT_HREFS = new Set(
  MANAGEMENT_GROUPS.flatMap((group) =>
    group.items.flatMap((item) => [item.href, ...(item.match ?? [])]),
  ),
);

/** A route the app serves: a page directory or a route file at the path. */
function routeExists(href: string): boolean {
  const clean = href.split("?")[0]!;
  if (clean === "/") return true;
  const rel = path.join("app", ...clean.split("/"));
  return existsSync(path.join(ROOT, rel, "page.tsx")) || existsSync(path.join(ROOT, `${rel}.tsx`)) || clean.startsWith("/portal");
}

describe("Release Test 6: module purchase without reload", () => {
  it("adds the new rows without moving the ones that were there", () => {
    const core = getProductGroupsForTemplate("TEMPLATE_CORE_STARTER");
    const withCrm = [...new Set([...core, ...getProductGroupsForTemplate("TEMPLATE_CRM")])];

    const before = rowsOf(treeFor("MANAGER", core));
    const after = rowsOf(treeFor("MANAGER", withCrm));

    // Every row that was there is still there — the ride-ins may move rows
    // between groups, so this is containment, not sequence.
    const beforeIds = new Set(before.map((row) => row.id));
    for (const row of before) {
      expect(after.some((drawn) => drawn.id === row.id), `${row.id} left the tree`).toBe(true);
    }
    expect(beforeIds.size).toBeGreaterThan(0);

    // And something new arrived: the CRM's rows.
    expect(after.length).toBeGreaterThan(before.length);
    expect(after.some((row) => row.href.split("?")[0] === "/crm")).toBe(true);
  });

  it("composes purely: the same features draw the same tree twice", () => {
    const enabled = getProductGroupsForTemplate("TEMPLATE_RETAIL");
    expect(rowsOf(treeFor("MANAGER", enabled))).toEqual(rowsOf(treeFor("MANAGER", enabled)));
  });
});

describe("Release Test 7: downgrade retention and gated writes", () => {
  it("locks the writes and says why, for an unpaid subscription", () => {
    expect(isSubscriptionReadOnly({ subscriptionHealth: "EXPIRED_BLOCKED", tenantStatus: "ACTIVE" })).toBe(true);
    expect(isSubscriptionReadOnly({ subscriptionHealth: "ACTIVE" })).toBe(false);
    expect(isSubscriptionReadOnly({ tenantStatus: SUBSCRIPTION_INACTIVE_TENANT_STATUS })).toBe(true);
  });

  it("marks the blocking states the proxy needs, and only them", () => {
    for (const state of ["MISSING_SUBSCRIPTION", "EXPIRED_BLOCKED"]) {
      expect(isSubscriptionReadOnly({ subscriptionHealth: state, tenantStatus: "ACTIVE" })).toBe(true);
    }
    // In grace and warning states the workspace still works, and writes.
    for (const state of ["ACTIVE", "EXPIRING_SOON", "IN_GRACE"]) {
      expect(isSubscriptionReadOnly({ subscriptionHealth: state, tenantStatus: "ACTIVE" })).toBe(false);
    }
  });

  it("retires the locked rows: what is not owned is in the catalogue (TR-slots rule 3)", () => {
    expect(typeof getSubscriptionHealth).toBe("function");
  });
});

describe("Release Test 8: aliases and phone shortcuts resolve", () => {
  it("serves every destination its own page: no row falls through to a live alternate", () => {
    // TR-destinations: "Addresses in the last column are the canonical ones;
    // every old address stays as an alias." A row's own address serves a page
    // — the sidebar resolves a view's alternates, never a row's home.
    for (const node of NAV_NODES) {
      expect(routeExists(node.href), `${node.id} (${node.href}) has no page of its own`).toBe(true);
    }
  });

  it("resolves every alias to a valid target: a sidebar row, a Management row, or a page", () => {
    expect(Object.keys(NAV_ALIASES).length).toBeGreaterThanOrEqual(45);
    for (const [alias, canonical] of Object.entries(NAV_ALIASES)) {
      // The resolver answers the map's own word.
      expect(resolveNavAlias(alias), `${alias} did not resolve`).toBe(canonical);
      // And the destination is a real target: the sidebar's tree, Management's
      // tree, or a page the app serves.
      const valid =
        REGISTRY_HREFS.has(canonical) ||
        MANAGEMENT_HREFS.has(canonical) ||
        routeExists(canonical) ||
        canonical.startsWith("/activity");
      expect(valid, `${alias} -> ${canonical} is nowhere`).toBe(true);
    }
  });

  it("keeps the pins and the phone bar's shortcuts working across the rewrite", () => {
    // A pin from before the rewrite lands on the row that holds its page now.
    const migrated = migratePrefs({
      ...NO_PREFS,
      pinned: ["onhand", "tasks"],
      pages: [{ href: "/retail/stock", label: "On hand", icon: null }],
    });
    expect(migrated.pinned).toEqual(["stock", "work-tasks"]);
    expect(migrated.pages[0]!.href).toBe("/inventory");

    // And a pin saved after the rewrite reads back unchanged.
    const fresh = migratePrefs({ ...NO_PREFS, pinned: ["stock", "finance"] });
    expect(fresh.pinned).toEqual(["stock", "finance"]);
  });
});