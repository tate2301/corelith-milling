/**
 * Release Test 1 — Zero unowned industries (PL-tests row 1).
 *
 * No tenant, template or persona is shown a product it does not own: the
 * features a workspace has are the ownership. A person with no features owns
 * nothing of the products — for every role, no vertical's row is drawn; a
 * template's tree offers only what its features open; and the top group
 * (Home, My work) and the shared foundation are what everyone always has.
 */
import { describe, expect, it } from "vitest";

import { composeNav } from "@/lib/nav/compose";
import { canOpenFor } from "@/lib/nav/gate";
import { getProductGroupsForTemplate } from "./helpers";

/** The registry's product groups, with the address prefixes each runs on. */
const VERTICALS: ReadonlyArray<readonly [group: string, prefixes: readonly string[]]> = [
  ["tender", ["/retail"]],
  ["campus", ["/schools"]],
  ["huchu", ["/gold"]],
  ["crm", ["/crm", "/records"]],
  ["assets", ["/maintenance"]],
  ["payroll", ["/payroll"]],
];

/** The groups every workspace has, whatever it runs (the foundation). */
const SHARED = new Set(["top", "stock", "books", "people", "insights", "saved"]);

const ROLES = ["SUPERADMIN", "MANAGER", "CLERK", "CASHIER", "TEACHER"] as const;

/** The paths the composed tree offers. */
const offered = (role: string, enabledFeatures: string[]) =>
  composeNav({ canOpen: canOpenFor({ role, enabledFeatures, workspaceProfile: null }) })
    .flatMap((group) => group.items)
    .flatMap((node) => [node.href, ...node.kids.map((kid) => kid.href)])
    .map((href) => href.split("?")[0]!);

describe("Release Test 1: zero unowned industries", () => {
  it("draws a person with no features nothing of the products, whatever their role", () => {
    for (const role of ROLES) {
      const paths = offered(role, []);
      for (const [, prefixes] of VERTICALS) {
        for (const prefix of prefixes) {
          expect(
            paths.some((path) => path === prefix || path.startsWith(`${prefix}/`)),
            `${role} drew ${prefix} owning nothing`,
          ).toBe(false);
        }
      }
    }
  });

  it("follows the features: a template's tree offers only what its features open", () => {
    for (const code of ["TEMPLATE_GOLD_MINE", "TEMPLATE_SCHOOLS", "TEMPLATE_RETAIL", "TEMPLATE_CRM", "TEMPLATE_TECH_WORKSHOP", "TEMPLATE_PAYROLL_BUREAU", "TEMPLATE_CORE_STARTER"] as const) {
      const enabledFeatures = getProductGroupsForTemplate(code);
      for (const role of ROLES) {
        const groups = composeNav({ canOpen: canOpenFor({ role, enabledFeatures, workspaceProfile: null }) });
        const open = canOpenFor({ role, enabledFeatures, workspaceProfile: null });

        // Every group drawn is the registry's own: a product group, the top,
        // or the foundation — never a stranger.
        for (const group of groups) {
          expect(SHARED.has(group.id) || VERTICALS.some(([id]) => id === group.id), `${code} drew a stranger: ${group.id}`).toBe(true);
          expect(group.items.length, `${code} drew ${group.id} empty`).toBeGreaterThan(0);
        }
        // Every row drawn is a row the gates opened.
        for (const group of groups) {
          for (const node of group.items) {
            expect(open(node.href) || open(node.href.split("?")[0]!), `${code} offered ${node.href} unopened`).toBe(true);
          }
        }
      }
    }
  });

  it("grows the tree when the features grow: a second vertical's rows appear", () => {
    const mine = getProductGroupsForTemplate("TEMPLATE_GOLD_MINE");
    const shop = getProductGroupsForTemplate("TEMPLATE_CRM");
    const both = [...new Set([...mine, ...shop])];

    // Rows are compared by node id — the resolved addresses move when the
    // features move (the Customers row's live alternates are feature-gated).
    const rowsOf = (feats: string[]) => {
      const groups = composeNav({ canOpen: canOpenFor({ role: "MANAGER", enabledFeatures: feats, workspaceProfile: null }) });
      return new Set(groups.flatMap((group) => group.items.flatMap((node) => [node.id, ...node.kids.map((kid) => kid.id)])));
    };
    const before = rowsOf(mine);
    const after = rowsOf(both);
    // The mine's rows are all still there.
    for (const id of before) expect(after.has(id), `${id} left the tree`).toBe(true);
    // And the shop's arrived: the CRM's own destination (Pipeline) — a row
    // that only opens on the CRM's features. The till's Sales row needs
    // `retail.pos`, which neither template grants: it is not the row that
    // grows here, and a parent never borrows a child's page to pretend.
    expect(after.has("deals")).toBe(true);
    expect(before.has("deals")).toBe(false);
  });
});