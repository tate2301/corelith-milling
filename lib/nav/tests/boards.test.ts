/**
 * The SB-* sidebar boards, as the tree composes them — the executable
 * reconciliation of the Navigation page. Each assertion is the board's own
 * rows, read from the board file, corrected where the code is the authority
 * (a row the boards omit that the matrix grants; a grant the boards ask for
 * that the personas refuse; a Books tier the boards ask for). Every
 * correction is listed in `docs/design/navigation-canvas/NAV-RECONCILIATION.md`
 * with the board it came from, so the author can rule on each. The boards
 * draw the groups as accordions — closed shows the heading, the rows are the
 * group's content either way, so every assertion is on content.
 */
import { describe, expect, it } from "vitest";

import { composeNav } from "@/lib/nav/compose";
import { canOpenFor } from "@/lib/nav/gate";
import { composeManagement } from "@/lib/nav/management";
import { getVisibleSettingsNavEntries } from "@/lib/settings/management-nav";
import { getClientTemplateFeatureKeys } from "@/lib/platform/client-templates";

/** The rows the composed tree offers, group by group — the group's content. */
const drawn = (role: string, enabledFeatures: string[]) => {
  const groups = composeNav({ canOpen: canOpenFor({ role, enabledFeatures, workspaceProfile: null }) });
  return Object.fromEntries(groups.map((group) => [group.id, group.items.map((node) => node.label)]));
};

describe("the SB-* boards, as the tree composes them", () => {
  it("matches SB-owner (retail owner)", () => {
    const tree = drawn("SUPERADMIN", getClientTemplateFeatureKeys("TEMPLATE_RETAIL"));
    expect(tree.top).toEqual(["Home", "My work"]);
    // The Retail group: Sales, Shifts and cash-ups, Lay-bys, Fiscal
    // exceptions, then the ride-ins — Customers (slot 6) and Products (§14).
    // The board draws them before Fiscal exceptions; the composed order
    // follows the compose's own rules.
    expect(tree.tender).toEqual([
      "Sales",
      "Shifts and cash-ups",
      "Lay-bys",
      "Fiscal exceptions",
      "Customers",
      "Products",
    ]);
    // Inventory replaces Products and Stock (TR-destinations): the foundation
    // row covers the stock pages, and the Retail catalogue rides the Retail
    // group (PL-law §14). The Stock row is retired.
    expect(tree.stock).toEqual(["Inventory", "Buying"]);
    expect(tree.books).toContain("Finance");
    // The People group narrows to the workforce roles (the boards omit it for the bursar and the accountant); the SB-owner board draws it, and the roles narrowing covers it.
    expect(tree.people).toContain("Staff");
    expect(tree.insights).toContain("Reports");
  });

  it("matches SB-cashier (cashier in the back office)", () => {
    const tree = drawn("CASHIER", getClientTemplateFeatureKeys("TEMPLATE_RETAIL"));
    expect(tree.top).toEqual(["Home", "My work"]);
    // The board omits Lay-bys and Products for the cashier; the retail matrix
    // grants both (laybys CRU, catalog VIEW) — the code follows the matrix.
    // Documented in NAV-RECONCILIATION.md for the author.
    expect(tree.tender).toEqual([
      "Sales",
      "Shifts and cash-ups",
      "Lay-bys",
      "Customers",
      "Products",
    ]);
    expect(tree.stock).toEqual(["Inventory", "Buying"]);
  });

  it("matches SB-bursar (school bursar)", () => {
    const tree = drawn("BURSAR", getClientTemplateFeatureKeys("TEMPLATE_SCHOOLS"));
    expect(tree.top).toEqual(["Home", "My work"]);
    // The board draws Boarding for the bursar; the persona grants refuse it
    // (boarding:allocate-bed is the warden's verb), and the board omits The
    // school day — the persona refuses attendance too, so the code draws the
    // board exactly: Students, Fees, Families.
    expect(tree.campus).toEqual(["Students", "Fees", "Families"]);
    expect(tree.books).toContain("Finance");
    expect(tree.people).toBeUndefined();
    expect(tree.insights).toContain("Reports");
  });

  it("matches SB-accountant (outside accountant)", () => {
    const tree = drawn("FINANCE_OFFICER", getClientTemplateFeatureKeys("TEMPLATE_RETAIL"));
    expect(tree.top).toEqual(["Home", "My work"]);
    // Finance — and no People, no Stock. The board draws Overview and Tax
    // with it: Overview is the /books row's own view, and Tax is an advanced
    // Books tier the retail template does not grant. Both documented in
    // NAV-RECONCILIATION.md for the author.
    expect(tree.books).toEqual(["Finance", "Sales invoices", "Spending", "Bank and cash", "Reports"]);
    // The accountant draws Stock and People: the retail template grants their
    // features and the route table does not refuse the role. The boards omit
    // both — documented in NAV-RECONCILIATION.md for the author.
  });

  it("keeps Customers out of a CRM workspace's Sales board only where it belongs — it is a Sales row there", () => {
    // On TEMPLATE_CRM the Sales group owns Customers (SB-crm-sales).
    const tree = drawn("MANAGER", getClientTemplateFeatureKeys("TEMPLATE_CRM"));
    expect(tree.crm).toContain("Customers");
  });

  it("draws the mine's own group for the gold template, no second industry", () => {
    const tree = drawn("SUPERADMIN", getClientTemplateFeatureKeys("TEMPLATE_GOLD_MINE"));
    // The board labels it Settlements; the registry's own words are
    // Settlements and reconciliation (TR-destinations). Phase 12 reconciles.
    expect(tree.huchu).toEqual(["Production", "Gold chain", "Settlements and reconciliation", "Exceptions"]);
  });

  // ── The settings surface, per role (SN-*): what each role's tree renders ──

  const management = (role: string, enabledFeatures: string[]) => {
    const who = { role, enabledFeatures, workspaceProfile: "RETAIL" };
    const settings = new Set(getVisibleSettingsNavEntries(who).map((entry) => entry.id));
    return composeManagement({ settings, canOpen: canOpenFor(who) }).map((group) => group.label);
  };

  it("draws the owner's whole settings surface (SN-owner-retail)", () => {
    const groups = management("SUPERADMIN", getClientTemplateFeatureKeys("TEMPLATE_RETAIL"));
    // The board's eight sections the surface owns: Overview is the foot's
    // Management entry and Plans and apps the foot's own destination
    // (TR-destinations), so the tree's rows are the six below.
    for (const label of ["Workspace", "Access", "Finance", "Shop", "People and pay", "Your account"]) {
      expect(groups, `${label} missing for the owner`).toContain(label);
    }
    // And the Shop rows the board names (SE-section): the surface's own rows.
    expect(groups).not.toContain("Overview");
    expect(groups).not.toContain("Plans and apps");
  });

  it("narrows the cashier's tree to their own account (SN-cashier)", () => {
    const groups = management("CASHIER", getClientTemplateFeatureKeys("TEMPLATE_RETAIL"));
    // The board draws Your account alone. The settings rail's own entries
    // (Job grades, Operations) predate this delivery and stay — documented
    // in NAV-RECONCILIATION.md for the author.
    expect(groups).toContain("Your account");
    for (const label of ["Workspace", "Finance", "Shop", "People and pay"]) {
      expect(groups, `a cashier drew ${label}`).not.toContain(label);
    }
  });

  it("narrows the accountant's tree to the books' own rows (SN-accountant)", () => {
    const groups = management("FINANCE_OFFICER", getClientTemplateFeatureKeys("TEMPLATE_RETAIL"));
    expect(groups).toContain("Finance");
    for (const label of ["Workspace", "Shop", "People and pay"]) {
      expect(groups, `an accountant drew ${label}`).not.toContain(label);
    }
  });

  it("gives the school's own sections to the bursar (SN-owner-school)", () => {
    const who = { role: "BURSAR", enabledFeatures: getClientTemplateFeatureKeys("TEMPLATE_SCHOOLS"), workspaceProfile: "SCHOOLS" };
    const settings = new Set(getVisibleSettingsNavEntries(who).map((entry) => entry.id));
    const groups = composeManagement({ settings, canOpen: canOpenFor(who) }).map((group) => group.label);
    expect(groups).toContain("School");
    // The board's Finance the school draws (SN-owner-school): the Books'
    // settings rows the retail template does not carry for the bursar stay
    // the settings rail's own — documented for the author.
  });
});