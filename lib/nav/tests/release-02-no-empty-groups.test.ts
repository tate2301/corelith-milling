/**
 * Release Test 2 — No empty groups (PL-tests row 2).
 *
 * A group with no row that passes the gate does not render, heading included:
 * for every template and a range of roles — including roles that open almost
 * nothing — every group in the composed tree has at least one row.
 */
import { describe, expect, it } from "vitest";

import { composeNav } from "@/lib/nav/compose";
import { canOpenFor } from "@/lib/nav/gate";
import { getProductGroupsForTemplate } from "./helpers";

const ROLES = ["SUPERADMIN", "MANAGER", "CLERK", "CASHIER", "TEACHER", "STUDENT"] as const;

describe("Release Test 2: no empty groups", () => {
  for (const code of ["TEMPLATE_GOLD_MINE", "TEMPLATE_SCHOOLS", "TEMPLATE_RETAIL", "TEMPLATE_CRM", "TEMPLATE_TECH_WORKSHOP", "TEMPLATE_PAYROLL_BUREAU", "TEMPLATE_CORE_STARTER"] as const) {
    for (const role of ROLES) {
      it(`draws no empty group for a ${role} on ${code}`, () => {
        const enabledFeatures = getProductGroupsForTemplate(code);
        const groups = composeNav({
          canOpen: canOpenFor({ role, enabledFeatures, workspaceProfile: "GENERAL" }),
        });
        expect(groups.length).toBeGreaterThan(0);
        for (const group of groups) {
          expect(group.items.length, `${code} ${role} group ${group.id} is empty`).toBeGreaterThan(0);
        }
      });
    }
  }

  it("draws nothing at all for a person who may open nothing", () => {
    const groups = composeNav({ canOpen: () => false });
    expect(groups).toEqual([]);
  });
});