import { describe, expect, it } from "vitest";

import { composeNav, normalizeContext } from "./compose";
import { GROUP_LABEL } from "./registry";
import {
  deriveEligibleIndustries,
  shouldShowIndustrySelector,
} from "@/lib/workspace-products";
import { getWorkspaceSidebarModel } from "@/lib/workspaces";

const allOpen = () => true;

describe("Phase 3 — Primary industry and contexts", () => {
  describe("Rule 2: Group heading suppression", () => {
    it("suppresses heading for a group with only 1 item (label is empty string)", () => {
      // Allow only one huchu row (Shift report). Customers stays out of the
      // mine's group: the gold context draws no other industry, and the
      // Customers row rides the industry group only where that industry is
      // the one drawn — with /records/customers closed it is nowhere.
      const groups = composeNav({
        canOpen: (href) => href === "/shift-report",
        products: ["huchu"],
      });
      const huchuGroup = groups.find((g) => g.id === "huchu");
      expect(huchuGroup).toBeDefined();
      expect(huchuGroup?.items.length).toBe(1);
      expect(huchuGroup?.label).toBe("");
    });

    it("keeps heading for a group with two or more items", () => {
      // huchu has multiple items (production, gold, settlement, exceptions)
      const groups = composeNav({
        canOpen: (href) => href.startsWith("/shift-report") || href.startsWith("/gold"),
        products: ["huchu"],
      });
      const huchuGroup = groups.find((g) => g.id === "huchu");
      expect(huchuGroup).toBeDefined();
      expect(huchuGroup!.items.length).toBeGreaterThanOrEqual(2);
      expect(huchuGroup?.label).toBe(GROUP_LABEL.huchu);
      expect(huchuGroup?.label).toBe("The mine");
    });

    it("drops empty groups completely (Rule 4)", () => {
      const groups = composeNav({
        canOpen: () => false,
        products: ["huchu", "tender"],
      });
      expect(groups.length).toBe(0);
    });
  });

  describe("Context normalization and switching", () => {
    it("normalizes context identifiers correctly", () => {
      expect(normalizeContext("overview")).toBe("overview");
      expect(normalizeContext("Company overview")).toBe("overview");
      expect(normalizeContext("company-overview")).toBe("overview");

      expect(normalizeContext("huchu")).toBe("huchu");
      expect(normalizeContext("gold-operations")).toBe("huchu");
      expect(normalizeContext("The mine")).toBe("huchu");
      expect(normalizeContext("mine")).toBe("huchu");

      expect(normalizeContext("tender")).toBe("tender");
      expect(normalizeContext("retail-operations")).toBe("tender");
      expect(normalizeContext("The floor")).toBe("tender");
      expect(normalizeContext("floor")).toBe("tender");

      expect(normalizeContext("campus")).toBe("campus");
      expect(normalizeContext("school-operations")).toBe("campus");
      expect(normalizeContext("School")).toBe("campus");

      expect(normalizeContext(null)).toBeNull();
      expect(normalizeContext(undefined)).toBeNull();
    });

    it("omits vertical industry groups in overview context", () => {
      const groups = composeNav({
        canOpen: allOpen,
        products: ["huchu", "tender", "assets", "crm"],
        context: "overview",
      });

      const groupIds = groups.map((g) => g.id);
      expect(groupIds).not.toContain("huchu");
      expect(groupIds).not.toContain("tender");
      expect(groupIds).not.toContain("campus");

      // Extensions and shared groups ride in overview
      expect(groupIds).toContain("top");
      expect(groupIds).toContain("assets");
      expect(groupIds).toContain("crm");
      expect(groupIds).toContain("stock");
      expect(groupIds).toContain("books");
      expect(groupIds).toContain("people");
      expect(groupIds).toContain("insights");
    });

    it("shows only the chosen vertical industry when context is specified", () => {
      const groupsGold = composeNav({
        canOpen: allOpen,
        products: ["huchu", "tender"],
        context: "gold-operations",
      });
      const goldGroupIds = groupsGold.map((g) => g.id);
      expect(goldGroupIds).toContain("huchu");
      expect(goldGroupIds).not.toContain("tender");

      const groupsRetail = composeNav({
        canOpen: allOpen,
        products: ["huchu", "tender"],
        context: "tender",
      });
      const retailGroupIds = groupsRetail.map((g) => g.id);
      expect(retailGroupIds).toContain("tender");
      expect(retailGroupIds).not.toContain("huchu");
    });

    it("ensures extension groups ride in every context", () => {
      const contexts = ["overview", "huchu", "tender", "campus"];
      for (const ctx of contexts) {
        const groups = composeNav({
          canOpen: allOpen,
          products: ["huchu", "tender", "campus", "assets", "crm", "payroll"],
          context: ctx,
        });
        const groupIds = groups.map((g) => g.id);
        expect(groupIds, `context: ${ctx}`).toContain("assets");
        expect(groupIds, `context: ${ctx}`).toContain("crm");
        expect(groupIds, `context: ${ctx}`).toContain("payroll");
      }
    });
  });

  describe("Entitlement derivation for eligible industries", () => {
    it("identifies single industry without showing selector", () => {
      const eligible = deriveEligibleIndustries({
        enabledFeatures: ["gold.home", "gold.chain"],
        workspaceProfile: "GOLD_MINE",
      });

      expect(eligible).toHaveLength(1);
      expect(eligible[0]).toMatchObject({
        id: "gold-operations",
        group: "huchu",
        label: "The mine",
        href: "/gold",
      });
      expect(shouldShowIndustrySelector(eligible)).toBe(false);
    });

    it("identifies two industries and shows selector when both are openable", () => {
      const eligible = deriveEligibleIndustries({
        enabledFeatures: ["gold.home", "retail.core"],
        workspaceProfile: "GENERAL",
      });

      expect(eligible).toHaveLength(2);
      expect(eligible.map((e) => e.id)).toEqual(["gold-operations", "retail-operations"]);
      expect(shouldShowIndustrySelector(eligible)).toBe(true);
    });

    it("hides selector if user may only open one of two owned industries (rights decide)", () => {
      const eligible = deriveEligibleIndustries({
        enabledFeatures: ["gold.home", "retail.core"],
        canOpen: (href) => href.startsWith("/gold"), // cannot open retail
      });

      expect(eligible).toHaveLength(1);
      expect(eligible[0]!.id).toBe("gold-operations");
      expect(shouldShowIndustrySelector(eligible)).toBe(false);
    });

    it("never includes extension products (Workshop, Payroll, CRM) in selector", () => {
      const eligible = deriveEligibleIndustries({
        enabledFeatures: ["gold.home", "workshop.core", "payroll.core", "crm.core"],
      });

      const eligibleIds = eligible.map((e) => e.id);
      expect(eligibleIds).toContain("gold-operations");
      expect(eligibleIds).not.toContain("service-workshop");
      expect(eligibleIds).not.toContain("payroll-services");
      expect(eligibleIds).not.toContain("crm-sales");
      expect(shouldShowIndustrySelector(eligible)).toBe(false);
    });

    it("never leaks unowned industries", () => {
      const eligible = deriveEligibleIndustries({
        enabledFeatures: ["schools.core"],
      });

      expect(eligible.map((e) => e.id)).toEqual(["school-operations"]);
      expect(shouldShowIndustrySelector(eligible)).toBe(false);
    });
  });

  describe("Workspace sidebar model integration", () => {
    it("returns primaryIndustryProduct, eligibleIndustries, and context", () => {
      const model = getWorkspaceSidebarModel({
        role: "OWNER",
        enabledFeatures: ["gold.home", "retail.core"],
        workspaceProfile: "GOLD_MINE",
        context: "gold-operations",
      });

      expect(model.primaryIndustryProduct).toBe("gold-operations");
      expect(model.eligibleIndustries.length).toBeGreaterThanOrEqual(1);
      expect(model.currentContext).toBe("gold-operations");
    });
  });
});
