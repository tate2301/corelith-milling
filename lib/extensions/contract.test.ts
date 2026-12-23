import { describe, expect, it, vi } from "vitest";

/**
 * The seams an industry fork plugs into, exercised with a stand-in vertical.
 *
 * `extensions/index.ts` is empty in core, so this test registers
 * `extensions/__fixture__` in its place and reads core's catalogues the way
 * the app does. If a core change stops an extension's features, bundles,
 * routes or templates from reaching gating and provisioning, this fails here,
 * before a fork syncs the change and finds out in production.
 */
vi.mock("@/extensions", async () => ({
  registeredExtensions: [(await import("@/extensions/__fixture__")).fixtureExtension],
}));
vi.mock("@/extensions/server", async () => ({
  registeredExtensionLoaders: (await import("@/extensions/__fixture__/server")).FIXTURE_LOADERS,
}));
vi.mock("@/extensions/nav-server", async () => ({
  registeredExtensionNav: [(await import("@/extensions/__fixture__/server")).FIXTURE_NAV],
}));

import { getBundleDefinition, BUNDLE_DEPENDENCIES, FEATURE_BUNDLES, FEATURE_CATALOG } from "@/lib/platform/feature-catalog";
import {
  getClientTemplateBundleCodes,
  getClientTemplateDefinition,
  getClientTemplateFeatureKeys,
} from "@/lib/platform/client-templates";
import { isKnownFeatureKey } from "@/lib/platform/gating/catalog-utils";
import { getFeatureDependencies } from "@/lib/platform/gating/feature-dependencies";
import { getAllRouteFeatureKeys, resolveFeatureKeyForPath } from "@/lib/platform/gating/route-registry";
import { composeNav } from "@/lib/nav/compose";
import { canOpenFor, navLayoutFor, productGroupsFor, visibleAddresses } from "@/lib/nav/gate";
import { readExtensionNav } from "@/lib/extensions/nav-server";
import { GROUP_LABEL, NAV_NODES, PRODUCT_GROUPS } from "@/lib/nav/registry";
import { isEquipmentCategoryAllowed } from "@/lib/maintenance/equipment-categories";
import { resolveVerticalDefaults } from "@/lib/platform/vertical-defaults";
import { getRegisteredRoles } from "@/lib/platform/vertical-role-registry";
import { canReadReport } from "@/lib/reports/access";
import { getReportDefinition, REPORT_DEFINITIONS } from "@/lib/reports/registry";
import { getReport, unpairedReportKeys } from "@/lib/reports/server";
import { getVerticalProductBundleForTemplate, resolveWorkspaceVerticalProductBundle } from "@/lib/workspace-products";

describe("an extension's contributions reach core", () => {
  it("its features are known catalogue entries in the extension domain", () => {
    expect(isKnownFeatureKey("fixture.home")).toBe(true);
    expect(isKnownFeatureKey("fixture.runs")).toBe(true);
    const runs = FEATURE_CATALOG.find((feature) => feature.key === "fixture.runs");
    expect(runs?.domain).toBe("extension");
    expect(runs?.defaultEnabled).toBe(false);
  });

  it("its bundle and bundle dependencies are core bundles", () => {
    expect(getBundleDefinition("ADDON_FIXTURE")?.features).toEqual(["fixture.home", "fixture.runs"]);
    expect(BUNDLE_DEPENDENCIES.ADDON_FIXTURE).toEqual(["ADDON_STORES_CORE"]);
  });

  it("every bundle names only catalogue features, as syncEntitlementCatalog requires", () => {
    const keys = new Set(FEATURE_CATALOG.map((feature) => feature.key));
    for (const bundle of FEATURE_BUNDLES) {
      for (const key of bundle.features) expect(keys.has(key), `${bundle.code} → ${key}`).toBe(true);
    }
  });

  it("its pages and API routes are gated on its features, longest prefix first", () => {
    expect(resolveFeatureKeyForPath("/fixture")).toBe("fixture.home");
    expect(resolveFeatureKeyForPath("/fixture/runs/42")).toBe("fixture.runs");
    expect(resolveFeatureKeyForPath("/api/fixture/runs/42")).toBe("fixture.runs");
    expect(getAllRouteFeatureKeys()).toEqual(expect.arrayContaining(["fixture.home", "fixture.runs"]));
  });

  it("its feature dependencies are enforced like core's", () => {
    expect(getFeatureDependencies("fixture.runs")).toEqual(["fixture.home", "stores.inventory"]);
  });

  it("its template provisions its bundles and their features", () => {
    expect(getClientTemplateDefinition("template_fixture")?.code).toBe("TEMPLATE_FIXTURE");
    expect(getClientTemplateBundleCodes("TEMPLATE_FIXTURE")).toEqual(["ADDON_STORES_CORE", "ADDON_FIXTURE"]);
    expect(getClientTemplateFeatureKeys("TEMPLATE_FIXTURE")).toEqual(
      expect.arrayContaining(["fixture.home", "fixture.runs", "stores.inventory"]),
    );
  });
});

describe("an extension's sidebar group", () => {
  const provisioned = getClientTemplateFeatureKeys("TEMPLATE_FIXTURE");
  const manager = { role: "MANAGER", enabledFeatures: provisioned, workspaceProfile: "GENERAL" };

  it("is a product group with its own heading and rows", () => {
    expect(PRODUCT_GROUPS).toContain("ext.fixture");
    expect(GROUP_LABEL["ext.fixture"]).toBe("The fixture");
    expect(NAV_NODES.filter((node) => node.group === "ext.fixture").map((node) => node.id)).toEqual([
      "fixture.home",
      "fixture.runs",
    ]);
  });

  it("shows to a workspace that has the features, first among its products", () => {
    const open = visibleAddresses(manager);
    expect(open.has("/fixture")).toBe(true);
    expect(open.has("/fixture/runs")).toBe(true);
    expect(productGroupsFor(open, "GENERAL")[0]).toBe("ext.fixture");

    const groups = composeNav({ canOpen: canOpenFor(manager), products: productGroupsFor(open, "GENERAL") });
    const fixture = groups.find((group) => group.id === "ext.fixture");
    expect(fixture?.label).toBe("The fixture");
    expect(fixture?.items.map((item) => item.href)).toEqual(["/fixture", "/fixture/runs"]);
    expect(fixture?.items[1]?.kids.map((kid) => kid.href)).toEqual([
      "/fixture/runs?state=open",
      "/fixture/runs?state=approved",
    ]);
  });

  it("hides rows whose feature the workspace lacks, and the group when none is left", () => {
    const homeOnly = { ...manager, enabledFeatures: provisioned.filter((key) => key !== "fixture.runs") };
    const open = visibleAddresses(homeOnly);
    expect(open.has("/fixture")).toBe(true);
    expect(open.has("/fixture/runs")).toBe(false);

    const none = { ...manager, enabledFeatures: provisioned.filter((key) => !key.startsWith("fixture.")) };
    const groups = composeNav({ canOpen: canOpenFor(none), products: productGroupsFor(visibleAddresses(none), "GENERAL") });
    expect(groups.some((group) => group.id === "ext.fixture")).toBe(false);
  });

  it("hides rows the role may not reach, as the proxy refuses them", () => {
    const rep = { ...manager, role: "SALES_REP" };
    expect(visibleAddresses(rep).has("/fixture")).toBe(false);
  });
});

describe("an extension's further groups and the rows it adds to core's", () => {
  const provisioned = getClientTemplateFeatureKeys("TEMPLATE_FIXTURE");
  const manager = { role: "MANAGER", enabledFeatures: provisioned, workspaceProfile: "GENERAL" };
  const compose = (who: typeof manager) =>
    composeNav({ canOpen: canOpenFor(who), products: productGroupsFor(visibleAddresses(who), "GENERAL") });

  it("draws its further group after its own, with its heading", () => {
    expect(PRODUCT_GROUPS).toContain("ext.fixture.gate");
    expect(GROUP_LABEL["ext.fixture.gate"]).toBe("Fixture gate");
    const ids = compose(manager).map((group) => group.id).filter((id) => id !== "top");
    expect(ids[0]).toBe("ext.fixture");
    expect(ids.indexOf("ext.fixture.gate")).toBeGreaterThan(ids.indexOf("ext.fixture"));
    expect(compose(manager).find((group) => group.id === "ext.fixture.gate")?.items.map((item) => item.href)).toEqual([
      "/fixture/gate/till",
    ]);
  });

  it("adds rows to a core group after core's own, and a child under a core row", () => {
    const stock = NAV_NODES.filter((node) => node.group === "stock");
    expect(stock.at(-1)?.id).toBe("fixture.fuel");
    expect(stock.find((node) => node.id === "buying")?.kids?.at(-1)?.id).toBe("fixture.goods-in");
    const drawn = compose(manager).find((group) => group.id === "stock");
    expect(drawn?.items.map((item) => item.id)).toContain("fixture.fuel");
    expect(visibleAddresses(manager).has("/fixture/stock/goods-in")).toBe(true);
  });

  it("runs a core product group on the strength of a row it adds there", () => {
    const groups = compose(manager);
    expect(groups.find((group) => group.id === "crm")?.items.map((item) => item.href)).toContain("/fixture/customers/routes");
  });

  it("hides every one of them without the extension's features", () => {
    const none = { ...manager, enabledFeatures: provisioned.filter((key) => !key.startsWith("fixture.")) };
    const hrefs = compose(none).flatMap((group) => group.items.flatMap((item) => [item.href, ...item.kids.map((kid) => kid.href)]));
    expect(hrefs.filter((href) => href.startsWith("/fixture"))).toEqual([]);
    expect(compose(none).some((group) => group.id === "ext.fixture.gate")).toBe(false);
  });
});

describe("an extension's layout, figures and people", () => {
  const provisioned = getClientTemplateFeatureKeys("TEMPLATE_FIXTURE");
  const manager = { role: "MANAGER", enabledFeatures: provisioned, workspaceProfile: "GENERAL" };
  const context = { userId: "u1", companyId: "c1", role: "MANAGER" };

  it("orders the groups and uses the trade's words while the workspace runs it", () => {
    const layout = navLayoutFor(visibleAddresses(manager), "GENERAL");
    const groups = composeNav({ canOpen: canOpenFor(manager), ...layout });
    const ids = groups.map((group) => group.id).filter((id) => id !== "top");
    expect(ids.slice(0, 3)).toEqual(["ext.fixture", "stock", "ext.fixture.gate"]);
    const stock = groups.find((group) => group.id === "stock");
    expect(stock?.label).toBe("Stores");
    // The trade's word for on-hand: Inventory replaced the old On hand row
    // (TR-destinations), so the label names the `inventory` node's view.
    expect(stock?.items.find((item) => item.id === "inventory")?.views?.find((view) => view.id === "inv-avail")?.label).toBe("Stock");
  });

  it("leaves a workspace that does not run it in core's order and words", () => {
    const other = { ...manager, enabledFeatures: provisioned.filter((key) => !key.startsWith("fixture.")) };
    const layout = navLayoutFor(visibleAddresses(other), "GENERAL");
    expect(layout.order).toEqual([]);
    expect(layout.groupLabels).toEqual({});
    expect(composeNav({ canOpen: canOpenFor(other), ...layout }).find((group) => group.id === "stock")?.label).toBe("Stock and buying");
  });

  it("counts its own rows only, and starts a person where their part of the trade works", async () => {
    const reading = await readExtensionNav(context, manager);
    expect(reading.badges).toEqual({ "/fixture/runs": "3" });
    expect(reading.home).toBe("/fixture/runs");
    // The till is left out of their sidebar, so off their phone too; core's rows are not the extension's to hide.
    expect(reading.hidden).toEqual(["/fixture/gate/till"]);
    expect(reading.phone).toEqual(["fixture.runs-open"]);
  });

  it("drops a start page the person may not open", async () => {
    const without = { ...manager, enabledFeatures: provisioned.filter((key) => key !== "fixture.runs") };
    expect((await readExtensionNav(context, without)).home).toBeNull();
  });

  it("keeps the sidebar when an extension's figures fail", async () => {
    const failing = { id: "fixture", badges: async () => { throw new Error("down"); }, persona: async () => { throw new Error("down"); } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await readExtensionNav(context, manager, [failing, { id: "fixture", hidden: async () => { throw new Error("down"); } }])).toEqual({ badges: {}, home: null, phone: [], hidden: [] });
    spy.mockRestore();
  });
});

describe("an extension's link into Management", () => {
  const provisioned = getClientTemplateFeatureKeys("TEMPLATE_FIXTURE");
  const settingsRow = (who: { role: string; enabledFeatures: string[]; workspaceProfile: string }) =>
    composeNav({ canOpen: canOpenFor(who), products: productGroupsFor(visibleAddresses(who), "GENERAL") })
      .flatMap((group) => group.items)
      .find((item) => item.id === "fixture.settings");

  it("shows to someone Management shows the row to, marked as Management's", () => {
    const owner = { role: "SUPERADMIN", enabledFeatures: provisioned, workspaceProfile: "GENERAL" };
    const kids = settingsRow(owner)?.kids ?? [];
    expect(kids.map((kid) => kid.href)).toEqual(["/fixture/settings", "/preferences/organization/sites"]);
    expect(kids[1]?.management).toBe("sites");
  });

  it("is hidden from someone Management does not show the row to", () => {
    const clerk = { role: "STOCK_CLERK", enabledFeatures: provisioned, workspaceProfile: "GENERAL" };
    expect(canOpenFor(clerk)("/preferences/organization/sites")).toBe(false);
    expect(settingsRow(clerk)?.kids.map((kid) => kid.href) ?? []).not.toContain("/preferences/organization/sites");
  });
});

describe("an extension's product, reports and roles", () => {
  const provisioned = getClientTemplateFeatureKeys("TEMPLATE_FIXTURE");
  const without = provisioned.filter((key) => !key.startsWith("fixture."));

  it("is the product of a GENERAL workspace that holds its features, with its own home", () => {
    const product = resolveWorkspaceVerticalProductBundle({ workspaceProfile: "GENERAL", enabledFeatures: provisioned });
    expect(product.id).toBe("ext.fixture");
    expect(product.workspaceLabel).toBe("The fixture");
    expect(product.preferredHomeHref).toBe("/fixture");
    expect(resolveWorkspaceVerticalProductBundle({ workspaceProfile: "GENERAL", enabledFeatures: without }).id).not.toBe(
      "ext.fixture",
    );
    expect(getVerticalProductBundleForTemplate("TEMPLATE_FIXTURE")?.id).toBe("ext.fixture");
  });

  it("does not take over a workspace a core vertical claims", () => {
    expect(resolveWorkspaceVerticalProductBundle({ workspaceProfile: "SCHOOLS", enabledFeatures: provisioned }).id).toBe(
      "school-operations",
    );
  });

  it("adds its reports, readable only with its feature, each paired with its loader", async () => {
    const runs = getReportDefinition("fixture-runs");
    expect(runs?.area).toBe("Fixture");
    expect(REPORT_DEFINITIONS.at(-1)?.key).toBe("fixture-runs");
    expect(unpairedReportKeys(REPORT_DEFINITIONS)).toEqual([]);
    expect(canReadReport(runs!, { role: "MANAGER", enabledFeatures: provisioned })).toBe(true);
    expect(canReadReport(runs!, { role: "MANAGER", enabledFeatures: without })).toBe(false);
    const report = getReport("fixture-runs");
    expect(report?.definition.key).toBe("fixture-runs");
  });

  it("offers its roles to a workspace that runs it", () => {
    expect(getRegisteredRoles("GENERAL", provisioned)).toContain("STOCK_CLERK");
    expect(getRegisteredRoles("GENERAL", without)).not.toContain("STOCK_CLERK");
  });
});

describe("an extension's defaults", () => {
  const provisioned = getClientTemplateFeatureKeys("TEMPLATE_FIXTURE");
  const without = provisioned.filter((key) => !key.startsWith("fixture."));

  it("adds its equipment categories, before OTHER, while the workspace runs it", () => {
    const categories = resolveVerticalDefaults({ workspaceProfile: "GENERAL", enabledFeatures: provisioned }).maintenance
      .equipmentCategories;
    expect(categories).toContain("FIXTURE_LINE");
    expect(categories.at(-1)).toBe("OTHER");
    expect(
      resolveVerticalDefaults({ workspaceProfile: "GENERAL", enabledFeatures: without }).maintenance.equipmentCategories,
    ).not.toContain("FIXTURE_LINE");
  });

  it("lets the equipment API save under them", () => {
    const args = { category: "FIXTURE_LINE", workspaceProfile: "GENERAL" };
    expect(isEquipmentCategoryAllowed({ ...args, enabledFeatures: provisioned })).toBe(true);
    expect(isEquipmentCategoryAllowed({ ...args, enabledFeatures: without })).toBe(false);
  });
});
