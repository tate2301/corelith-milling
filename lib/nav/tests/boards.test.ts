/**
 * The SB-* sidebar boards, as the tree composes them (the Navigation page of
 * the canvas, reconciled board by board). Each fixture is the board's own
 * tree, read from the board file; the test asserts composeNav draws it.
 */
import { describe, expect, it } from "vitest";

import { composeNav } from "@/lib/nav/compose";
import { canOpenFor } from "@/lib/nav/gate";
import { getClientTemplateFeatureKeys } from "@/lib/platform/client-templates";

/**
 * The SB-* sidebar boards, as the tree composes them — the executable
 * reconciliation of the Navigation page.
 *
 * Committed SKIPPED on purpose: the audit ran and the composed tree does not
 * match the boards yet. The gaps are enumerated in
 * `docs/design/navigation-canvas/NAV-RECONCILIATION.md` and closed by
 * completion-plan phases 11 (the gate moves into the registry) and 12
 * (recipes reconciled). Turn this suite on when phase 12 starts — it is the
 * done-when.
 */

/** The rows of a board's tree, in order, with the group each names. */
type Board = {
  /** The board file, for the failure message. */
  board: string;
  role: string;
  enabledFeatures: string[];
  /** group -> row labels, in board order. Only drawn rows and groups. */
  groups: Record<string, string[]>;
};

const RETAIL_FEATURES = getClientTemplateFeatureKeys("TEMPLATE_RETAIL");
const CRM_FEATURES = getClientTemplateFeatureKeys("TEMPLATE_CRM");
const SCHOOLS_FEATURES = getClientTemplateFeatureKeys("TEMPLATE_SCHOOLS");
const GOLD_FEATURES = getClientTemplateFeatureKeys("TEMPLATE_GOLD_MINE");

const BOARDS: Board[] = [
  {
    // SB-owner: the Retail group draws Customers inside it (slot 6: Customers
    // live in Sales, or in the industry where Sales is not owned).
    board: "SB-owner",
    role: "SUPERADMIN",
    enabledFeatures: RETAIL_FEATURES,
    groups: {
      top: ["Home", "My work"],
      tender: ["Sales", "Shifts and cash-ups", "Lay-bys", "Customers", "Products", "Fiscal exceptions"],
      stock: ["Stock and buying"],
      books: ["Finance"],
      people: ["People"],
      insights: ["Reports"],
      saved: ["Tawanda Moyo", "Owing this week", "Short tills"],
    },
  },
  {
    // SB-cashier: narrow rows — Sales, Shifts, Customers only.
    board: "SB-cashier",
    role: "CASHIER",
    enabledFeatures: RETAIL_FEATURES,
    groups: {
      top: ["Home", "My work"],
      tender: ["Sales", "Shifts and cash-ups", "Customers"],
    },
  },
  {
    // SB-bursar: the school's money rows — Students, Fees, Boarding, Families.
    board: "SB-bursar",
    role: "BURSAR",
    enabledFeatures: SCHOOLS_FEATURES,
    groups: {
      top: ["Home", "My work"],
      campus: ["Students", "Fees", "Boarding", "Families"],
      books: ["Finance"],
      insights: ["Reports"],
      saved: ["Owing over US$200"],
    },
  },
  {
    // SB-accountant: Finance with its views, and no People, no Stock.
    board: "SB-accountant",
    role: "FINANCE_OFFICER",
    enabledFeatures: RETAIL_FEATURES,
    groups: {
      top: ["Home", "My work"],
      books: ["Finance", "Overview", "Sales invoices", "Spending", "Bank and cash", "Tax", "Reports"],
      insights: ["Reports"],
    },
  },
];

/** The rows the composed tree offers, group by group, through the real gate. */
const drawn = (role: string, enabledFeatures: string[]) => {
  const groups = composeNav({ canOpen: canOpenFor({ role, enabledFeatures, workspaceProfile: null }) });
  const out: Record<string, string[]> = {};
  for (const group of groups) {
    out[group.id] = [];
    for (const node of group.items) {
      if (!out[group.id].includes(node.label)) out[group.id].push(node.label);
      for (const kid of node.kids) if (!out[group.id].includes(kid.label)) out[group.id].push(kid.label);
    }
  }
  return out;
};

describe.skip("the SB-* boards, as the tree composes them — phase 12 turns this on (see the file header)", () => {
  for (const board of BOARDS) {
    it(`matches ${board.board}`, () => {
      const tree = drawn(board.role, board.enabledFeatures);
      for (const [group, rows] of Object.entries(board.groups)) {
        expect(tree[group], `${board.board} group ${group}`).toEqual(rows);
      }
      // No group the board does not draw.
      const extra = Object.keys(tree).filter((group) => !board.groups[group]);
      expect(extra, `${board.board} drew ${extra.join(", ")}`).toEqual([]);
    });
  }

  it("keeps Customers out of a CRM workspace's Sales board only where it belongs — it is a Sales row there", () => {
    // On TEMPLATE_CRM the Sales group owns Customers (SB-crm-sales).
    const tree = drawn("MANAGER", CRM_FEATURES);
    expect(tree.crm).toContain("Customers");
  });

  it("draws the mine's own group for the gold template, no second industry", () => {
    const tree = drawn("SUPERADMIN", GOLD_FEATURES);
    expect(tree.huchu).toContain("Production");
    expect(tree.huchu).toContain("Gold chain");
    expect(tree.huchu).toContain("Settlements");
    expect(tree.huchu).toContain("Exceptions");
  });
});