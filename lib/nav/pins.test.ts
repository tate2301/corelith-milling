/**
 * Pins and arrangement across the registry's v3 rewrite (P9-04): a saved
 * arrangement maps onto the rows that hold its addresses now — every list and
 * each group's order, a pinned page's old address through the alias resolver —
 * and an id whose destination dissolved maps to the row that took it in,
 * never to a row that does not exist. Storage is never rewritten.
 */
import { describe, expect, it } from "vitest";

import { NAV_NODES } from "./registry";
import { migrateNavId, migratePrefs } from "./pins";
import { NO_PREFS, parsePrefs, type NavPrefs } from "./prefs";

/** Every id the migration names is a row the v3 registry draws, or null. */
const v3Ids = new Set(
  NAV_NODES.flatMap((node) => [node.id, ...(node.views ?? node.kids ?? []).map((view) => view.id)]),
);

describe("migrateNavId", () => {
  it("maps the old registry's ids onto the rows that hold the same addresses", () => {
    expect(migrateNavId("onhand")).toBe("stock");
    expect(migrateNavId("money")).toBe("finance");
    expect(migrateNavId("equipment")).toBe("assets-equip");
    expect(migrateNavId("suppliers")).toBe("buy-suppliers");
  });

  it("keeps a v3 id as itself, and drops an id no registry knows", () => {
    expect(migrateNavId("stock")).toBe("stock");
    expect(migrateNavId("reports")).toBe("reports");
    expect(migrateNavId("not-a-row")).toBeNull();
  });
});

describe("migratePrefs", () => {
  it("moves a pre-v3 arrangement onto the v3 rows, keeping the person's order", () => {
    const saved: NavPrefs = {
      ...NO_PREFS,
      pinned: ["onhand", "money", "equipment"],
      hidden: ["projects"],
      folded: ["payroll"],
      opened: ["counts"],
      order: { "the-mine": ["shiftrep", "plantrep", "onhand"] },
      pages: [],
    };
    const migrated = migratePrefs(saved);
    expect(migrated.pinned).toEqual(["stock", "finance", "assets-equip"]);
    expect(migrated.hidden).toEqual(["activities"]);
    expect(migrated.folded).toEqual(["payruns"]);
    expect(migrated.opened).toEqual(["stock-counts"]);
    expect(migrated.order["the-mine"]).toEqual(["prod-shift", "prod-plant", "stock"]);
  });

  it("collapses two old ids that name one row to its first place, and never names a row twice as pinned and hidden", () => {
    const migrated = migratePrefs({
      ...NO_PREFS,
      pinned: ["tasks", "tasks-all", "onhand"],
      hidden: ["tasks-follow", "stock"],
      pages: [],
    });
    expect(migrated.pinned).toEqual(["work-tasks", "stock"]);
    expect(migrated.hidden).toEqual([]);
  });

  it("maps a pinned page's old address through the alias resolver, keeping its query", () => {
    const migrated = migratePrefs({
      ...NO_PREFS,
      pages: [
        { href: "/retail/stock", label: "On hand", icon: null },
        { href: "/accounting/sales?view=customers", label: "Customers", icon: null },
      ],
    });
    expect(migrated.pages[0]!.href).toBe("/inventory");
    expect(migrated.pages[1]!.href).toBe("/books/invoices?view=customers");
  });

  it("leaves an arrangement already in v3 ids, and none at all, unchanged", () => {
    const current: NavPrefs = {
      ...NO_PREFS,
      pinned: ["stock", "finance"],
      hidden: ["reports"],
      folded: ["payruns"],
      opened: [],
      order: { stock: ["inventory", "buying"] },
      pages: [{ href: "/records/customers", label: "Customers", icon: null }],
    };
    expect(migratePrefs(current)).toEqual(current);
    expect(migratePrefs(NO_PREFS)).toBe(NO_PREFS);
  });

  it("names only rows the v3 registry draws", () => {
    const saved: NavPrefs = {
      ...NO_PREFS,
      pinned: ["onhand", "ri-sales", "not-a-row"],
      hidden: ["bc-rates", "crm-knowledge"],
      folded: ["everyone"],
      opened: ["old-view"],
      order: { anywhere: ["tasks", "mystery"] },
      pages: [],
    };
    const migrated = migratePrefs(saved);
    for (const id of [...migrated.pinned, ...migrated.hidden, ...migrated.folded, ...migrated.opened]) {
      expect(v3Ids.has(id), id).toBe(true);
    }
    for (const ids of Object.values(migrated.order)) {
      for (const id of ids) expect(v3Ids.has(id), id).toBe(true);
    }
  });
});

describe("parsePrefs", () => {
  it("migrates on read, so a saved arrangement reaches every reader migrated", () => {
    const raw = JSON.stringify({
      pinned: ["onhand", "money"],
      hidden: [],
      folded: [],
      opened: [],
      order: {},
      pages: [],
    });
    expect(parsePrefs(raw).pinned).toEqual(["stock", "finance"]);
  });

  it("keeps dropping what is not the shape", () => {
    expect(parsePrefs("not json")).toBe(NO_PREFS);
    expect(parsePrefs(null)).toBe(NO_PREFS);
    const junk = JSON.stringify({ pinned: "no", hidden: [1, true, "stock"], order: "no" });
    const parsed = parsePrefs(junk);
    expect(parsed.hidden).toEqual(["stock"]);
    expect(parsed.order).toEqual({});
  });
});