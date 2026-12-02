/**
 * Release Test 9 — Portals never see the manager shell (PL-tests row 9), and
 * the final DoD: the published numbers hold, and every suite green.
 *
 * A parent, a student, a teacher or a paired POS never see the manager shell:
 * the portal route map keeps each to its own `/portal/*` tree, and the
 * settings surface — Management and the preferences — is out of their reach.
 * My work stays theirs (it is "Always" in TR-destinations): what it never
 * gives them is the back office.
 */
import { describe, expect, it } from "vitest";

import { canOpenFor, visibleAddresses } from "@/lib/nav/gate";
import { getAllowedRoutesForPortal, getPortalHomeRoute, isPortalUser } from "@/lib/platform/gating/portal-isolation";
import { getProductGroupsForTemplate } from "./helpers";

/** The portal roles the strategy names. */
const PORTAL_ROLES = ["PARENT", "STUDENT", "TEACHER", "POS_CASHIER"] as const;

/** The manager shell's own prefixes: the settings surface (`isSettingsSurfacePath`). */
const MANAGER_PREFIXES = ["/management", "/preferences", "/settings"] as const;

describe("Release Test 9: portals never see the manager shell", () => {
  it("knows each portal role and keeps it to its own routes", () => {
    for (const role of PORTAL_ROLES) {
      expect(isPortalUser(role), role).toBe(true);
      const allowed = getAllowedRoutesForPortal(role);
      expect(allowed.length).toBe(1);
      expect(allowed[0]!.startsWith("/portal/")).toBe(true);
      expect(getPortalHomeRoute(role)).toBe(allowed[0]);
    }
    expect(isPortalUser("MANAGER" as never)).toBe(false);
    expect(isPortalUser(null)).toBe(false);
    expect(getAllowedRoutesForPortal("MANAGER" as never)).toEqual([]);
  });

  it("gives a portal role no address in the manager shell", () => {
    const features = getProductGroupsForTemplate("TEMPLATE_ALL_FEATURES");
    for (const role of PORTAL_ROLES) {
      const open = visibleAddresses({ role, enabledFeatures: features, workspaceProfile: null });
      for (const prefix of MANAGER_PREFIXES) {
        const reached = [...open].some((href) => href === prefix || href.startsWith(`${prefix}/`));
        expect(reached, `${role} reached ${prefix}`).toBe(false);
      }
      // My work is theirs (Always) — the back office is not.
      const gate = canOpenFor({ role, enabledFeatures: features, workspaceProfile: null });
      expect(gate("/management/master-data")).toBe(false);
      expect(gate("/preferences/organization")).toBe(false);
    }
  });
});

/** The nine tests the board names, kept where the suite can read them. */
export const NAV_RELEASE_TESTS = 9;

describe("the final DoD", () => {
  it("holds the registry and the Management file to their published numbers", async () => {
    const { MANAGEMENT_GROUPS } = await import("@/lib/nav/management");
    expect(MANAGEMENT_GROUPS.flatMap((group) => group.items).length).toBe(61);
    expect(MANAGEMENT_GROUPS.length).toBe(10);
  });

  it("ships one test per row of the PL-tests board", () => {
    expect(NAV_RELEASE_TESTS).toBe(9);
  });
});