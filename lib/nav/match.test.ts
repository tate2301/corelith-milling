import { describe, expect, it } from "vitest";

import type { ComposedGroup } from "./compose";
import { activeNav, NAV_ALIASES, resolveNavAlias } from "./match";

describe("NAV_ALIASES and resolveNavAlias", () => {
  it("resolves canonical Phase 1 routes from legacy addresses", () => {
    expect(Object.keys(NAV_ALIASES).length).toBeGreaterThan(40);
    expect(resolveNavAlias("/crm/tasks")).toBe("/work");
    expect(resolveNavAlias("/crm/daily-reports")).toBe("/work");
    expect(resolveNavAlias("/preferences/organization/billing")).toBe("/plans");
    expect(resolveNavAlias("/management/marketplace")).toBe("/plans");
    expect(resolveNavAlias("/retail/stock")).toBe("/inventory");
    expect(resolveNavAlias("/retail/buying")).toBe("/buying");
  });

  it("resolves the 9 legacy Stores module routes", () => {
    expect(resolveNavAlias("/stores")).toBe("/inventory");
    expect(resolveNavAlias("/stores/inventory")).toBe("/inventory");
    expect(resolveNavAlias("/stores/dashboard")).toBe("/inventory");
    expect(resolveNavAlias("/stores/locations")).toBe("/inventory");
    expect(resolveNavAlias("/stores/movements")).toBe("/inventory");
    expect(resolveNavAlias("/stores/issue")).toBe("/inventory");
    expect(resolveNavAlias("/stores/catalogue")).toBe("/retail/products");
    expect(resolveNavAlias("/stores/price-lists")).toBe("/retail/products/price-lists");
    expect(resolveNavAlias("/stores/receive")).toBe("/buying");
    expect(resolveNavAlias("/stores/fuel")).toBe("/maintenance/fuel");
  });

  it("resolves the 18 legacy Accounting module routes", () => {
    expect(resolveNavAlias("/accounting")).toBe("/books");
    expect(resolveNavAlias("/accounting/sales")).toBe("/books/invoices");
    expect(resolveNavAlias("/accounting/receivables")).toBe("/books/customers");
    expect(resolveNavAlias("/accounting/purchases")).toBe("/books/bills");
    expect(resolveNavAlias("/accounting/payables")).toBe("/books/suppliers");
    expect(resolveNavAlias("/accounting/banking")).toBe("/books/accounts");
    expect(resolveNavAlias("/accounting/tax")).toBe("/books/tax");
    expect(resolveNavAlias("/accounting/tax/setup")).toBe("/books/tax");
    expect(resolveNavAlias("/accounting/fiscalisation")).toBe("/books/tax");
    expect(resolveNavAlias("/accounting/journals")).toBe("/books/reports");
    expect(resolveNavAlias("/accounting/trial-balance")).toBe("/books/reports");
    expect(resolveNavAlias("/accounting/periods")).toBe("/books/reports");
    expect(resolveNavAlias("/accounting/financial-statements")).toBe("/books/reports");
    expect(resolveNavAlias("/accounting/financial-reports")).toBe("/books/reports");
    expect(resolveNavAlias("/accounting/chart-of-accounts")).toBe("/books/reports");
    expect(resolveNavAlias("/accounting/cost-centers")).toBe("/books/reports");
    expect(resolveNavAlias("/accounting/currency")).toBe("/books/reports");
    expect(resolveNavAlias("/accounting/posting-rules")).toBe("/books/reports");
  });

  it("resolves CRM duplicate routes to their canonical homes", () => {
    expect(resolveNavAlias("/crm/invoices")).toBe("/books/invoices");
    expect(resolveNavAlias("/crm/quotes")).toBe("/books/quotes");
    expect(resolveNavAlias("/crm/receipts")).toBe("/books/accounts");
    expect(resolveNavAlias("/crm/requisitions")).toBe("/buying");
    expect(resolveNavAlias("/crm/collections")).toBe("/books/invoices");
    expect(resolveNavAlias("/crm/forms")).toBe("/build");
    expect(resolveNavAlias("/crm/reports")).toBe("/reports");
    expect(resolveNavAlias("/crm/templates")).toBe("/build");
    expect(resolveNavAlias("/crm/build")).toBe("/build");
  });

  it("resolves schools shortcuts and unlisted views", () => {
    expect(resolveNavAlias("/schools/fees")).toBe("/schools/finance");
    expect(resolveNavAlias("/schools/classes")).toBe("/management/master-data/schools/classes");
    expect(resolveNavAlias("/schools/subjects")).toBe("/management/master-data/schools/subjects");
    expect(resolveNavAlias("/schools/academics")).toBe("/management/master-data/schools/years");
    // The Students destination's own views (TR-destinations): the behaviour
    // log and the alumni directory serve them, so they highlight the row.
    expect(resolveNavAlias("/schools/alumni")).toBe("/schools/students/alumni");
    expect(resolveNavAlias("/schools/boarding/welfare")).toBe("/schools/boarding");
    expect(resolveNavAlias("/schools/conduct")).toBe("/schools/students/conduct");
    expect(resolveNavAlias("/schools/library")).toBe("/schools/results");
    expect(resolveNavAlias("/schools/transport")).toBe("/schools/attendance");
    expect(resolveNavAlias("/schools/homework")).toBe("/schools/results");
  });

  it("resolves previously unlinked pages to their canonical destinations", () => {
    expect(resolveNavAlias("/gold/prices")).toBe("/gold/settlement");
    // `/gold/allocations` is a page of its own: it resolves to itself, not
    // through the stale entry that pointed it at `/gold/transit`.
    expect(resolveNavAlias("/gold/allocations")).toBe("/gold/allocations");
    expect(resolveNavAlias("/gold/settlement/approvals")).toBe("/gold/settlement");
    expect(resolveNavAlias("/gold/settlement/payouts")).toBe("/gold/settlement");
    expect(resolveNavAlias("/gold/reconciliation")).toBe("/gold/reconciliation");
    expect(resolveNavAlias("/gold/audit")).toBe("/gold/exceptions");
    expect(resolveNavAlias("/retail/shifts/end-of-day/days")).toBe("/retail/shifts");
    expect(resolveNavAlias("/retail/buying/orders/vane")).toBe("/buying");
    expect(resolveNavAlias("/explore/templates")).toBe("/explore");
    expect(resolveNavAlias("/maintenance/breakdown")).toBe("/maintenance/work-orders");
  });

  it("leaves unknown or already-canonical routes unmodified", () => {
    expect(resolveNavAlias("/unknown/route")).toBe("/unknown/route");
    expect(resolveNavAlias("/work")).toBe("/work");
    expect(resolveNavAlias("/plans")).toBe("/plans");
    expect(resolveNavAlias("/inventory")).toBe("/inventory");
    expect(resolveNavAlias("/buying")).toBe("/buying");
  });
});

describe("activeNav with alias support", () => {
  const sampleGroups: ComposedGroup[] = [
    {
      id: "top",
      label: "",
      items: [
        {
          id: "work",
          group: "top",
          label: "My work",
          icon: "tray",
          href: "/work",
          kids: [],
        },
      ],
    },
    {
      id: "stock",
      label: "Stock and buying",
      items: [
        {
          id: "inventory",
          group: "stock",
          label: "Inventory",
          icon: "box",
          href: "/inventory",
          kids: [
            { id: "movements", label: "Movements", icon: "arrow-left-right", href: "/inventory/movements" },
          ],
        },
        {
          id: "buying",
          group: "stock",
          label: "Buying",
          icon: "cart",
          href: "/buying",
          kids: [],
        },
      ],
    },
    {
      id: "saved",
      label: "Plans",
      items: [
        {
          id: "plans",
          group: "saved",
          label: "Plans and apps",
          icon: "grid",
          href: "/plans",
          kids: [],
        },
      ],
    },
  ];

  it("matches canonical routes directly", () => {
    const hit = activeNav(sampleGroups, "/work", null);
    expect(hit).not.toBeNull();
    expect(hit?.nodeId).toBe("work");
    expect(hit?.href).toBe("/work");
  });

  it("resolves legacy /crm/tasks to /work nav item", () => {
    const hit = activeNav(sampleGroups, "/crm/tasks", null);
    expect(hit).not.toBeNull();
    expect(hit?.nodeId).toBe("work");
    expect(hit?.href).toBe("/work");
  });

  it("resolves /stores/inventory to /inventory nav item", () => {
    const hit = activeNav(sampleGroups, "/stores/inventory", null);
    expect(hit).not.toBeNull();
    expect(hit?.nodeId).toBe("inventory");
    expect(hit?.href).toBe("/inventory");
  });

  it("resolves /stores/receive to /buying nav item", () => {
    const hit = activeNav(sampleGroups, "/stores/receive", null);
    expect(hit).not.toBeNull();
    expect(hit?.nodeId).toBe("buying");
    expect(hit?.href).toBe("/buying");
  });

  it("resolves /management/marketplace to /plans nav item", () => {
    const hit = activeNav(sampleGroups, "/management/marketplace", null);
    expect(hit).not.toBeNull();
    expect(hit?.nodeId).toBe("plans");
    expect(hit?.href).toBe("/plans");
  });

  it("resolves child routes like /inventory/movements", () => {
    const hit = activeNav(sampleGroups, "/inventory/movements", null);
    expect(hit).not.toBeNull();
    expect(hit?.nodeId).toBe("inventory");
    expect(hit?.kidId).toBe("movements");
    expect(hit?.href).toBe("/inventory/movements");
  });
});
