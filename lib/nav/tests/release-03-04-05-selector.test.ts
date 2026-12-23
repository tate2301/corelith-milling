/**
 * Release Tests 3, 4 and 5 — the context selector (PL-tests rows 3–5).
 *
 * 3. A workspace owning one industry shows the switcher and no context
 *    selector.
 * 4. The selector shows only for a person who may open both industries; a
 *    person who may open one sees that industry alone.
 * 5. Buying CRM adds the Sales group and no selector option.
 */
import { describe, expect, it } from "vitest";

import { composeNav, normalizeContext } from "@/lib/nav/compose";
import { canOpenFor } from "@/lib/nav/gate";
import { VERTICAL_NAV_GROUPS } from "@/lib/workspace-products";
import { getProductGroupsForTemplate } from "./helpers";
import { deriveEligibleIndustries, shouldShowIndustrySelector } from "@/lib/workspace-products";

/** A person's industries, as the sidebar derives them. */
const industriesFor = (who: { role: string; enabledFeatures?: string[]; workspaceProfile?: string | null }) =>
  deriveEligibleIndustries({
    enabledFeatures: who.enabledFeatures,
    workspaceProfile: who.workspaceProfile ?? null,
    canOpen: (href) => canOpenFor({ role: who.role, enabledFeatures: who.enabledFeatures, workspaceProfile: who.workspaceProfile ?? null })(href),
  });

describe("Release Test 3: one industry, no selector", () => {
  for (const code of ["TEMPLATE_GOLD_MINE", "TEMPLATE_SCHOOLS", "TEMPLATE_RETAIL", "TEMPLATE_CRM", "TEMPLATE_TECH_WORKSHOP", "TEMPLATE_PAYROLL_BUREAU"] as const) {
    it(`shows no context selector on ${code}, which owns one industry`, () => {
      const enabledFeatures = getProductGroupsForTemplate(code);
      for (const role of ["SUPERADMIN", "MANAGER", "CLERK"] as const) {
        const who = { role, enabledFeatures, workspaceProfile: null };
        expect(shouldShowIndustrySelector(industriesFor(who)), `${role} on ${code}`).toBe(false);
      }
    });
  }
});

describe("Release Test 4: two industries, selector for the authorised", () => {
  /** A split tenant: the mine and the shop, on the two templates' features. */
  const split = [...new Set([...getProductGroupsForTemplate("TEMPLATE_GOLD_MINE"), ...getProductGroupsForTemplate("TEMPLATE_RETAIL")])];

  it("shows the selector to a person who may open both, and both industries in it", () => {
    const who = { role: "MANAGER", enabledFeatures: split, workspaceProfile: null };
    const industries = industriesFor(who);
    expect(industries.length).toBe(2);
    expect(shouldShowIndustrySelector(industries)).toBe(true);
    // Each industry's own row is a place this person may actually open: the
    // selector's hrefs are the switcher's targets, the rows are the tree's.
    const open = canOpenFor(who);
    const tree = composeNav({ canOpen: open });
    for (const industry of industries) {
      const row = tree.find((group) => VERTICAL_NAV_GROUPS.includes(group.id) && normalizeContext(group.id) === normalizeContext(industry.id));
      expect(row, `${industry.id} drew no group`).toBeTruthy();
      expect(open(row!.items[0]!.href), `${industry.id}'s first row`).toBe(true);
    }
  });

  it("shows one industry to a person whose features reach only one, and no selector", () => {
    const mine = industriesFor({ role: "MANAGER", enabledFeatures: getProductGroupsForTemplate("TEMPLATE_GOLD_MINE"), workspaceProfile: null });
    expect(mine.length).toBe(1);
    expect(shouldShowIndustrySelector(mine)).toBe(false);

    // A role that cannot open the mine's pages is offered neither.
    const student = industriesFor({ role: "STUDENT", enabledFeatures: split, workspaceProfile: null });
    expect(shouldShowIndustrySelector(student)).toBe(false);
  });

  it("keeps the composed tree on one industry at a time", () => {
    const who = { role: "MANAGER", enabledFeatures: split, workspaceProfile: null };
    const open = canOpenFor(who);
    expect(composeNav({ canOpen: open }).some((group) => group.id === "huchu")).toBe(true);
    expect(composeNav({ canOpen: open }).some((group) => group.id === "tender")).toBe(true);

    // With the context pinned to the mine, the shop's rows are out of the tree.
    const mine = composeNav({ canOpen: open, context: "huchu" });
    expect(mine.some((group) => group.id === "huchu")).toBe(true);
    expect(mine.some((group) => group.id === "tender")).toBe(false);

    // And the switcher's own words normalize to the groups it offers.
    expect(normalizeContext("gold-operations")).toBe("huchu");
    expect(normalizeContext("retail")).toBe("tender");
  });
});

describe("Release Test 5: CRM alone adds Sales, no selector", () => {
  it("adds the Sales group for a template whose vertical is CRM", () => {
    const enabledFeatures = getProductGroupsForTemplate("TEMPLATE_CRM");
    for (const role of ["SUPERADMIN", "MANAGER"] as const) {
      const who = { role, enabledFeatures, workspaceProfile: null };
      const groups = composeNav({ canOpen: canOpenFor(who) });
      const crm = groups.find((group) => group.id === "crm");
      expect(crm, `${role} has no Sales group`).toBeTruthy();
      expect(crm!.label).toBe("Sales");
      // One vertical: no selector.
      expect(shouldShowIndustrySelector(industriesFor(who))).toBe(false);
    }
  });

  it("keeps CRM's destinations open on the features the template grants", () => {
    const enabledFeatures = getProductGroupsForTemplate("TEMPLATE_CRM");
    const open = canOpenFor({ role: "MANAGER", enabledFeatures, workspaceProfile: null });
    expect(open("/crm")).toBe(true);
    expect(open("/crm/deals")).toBe(true);
  });
});