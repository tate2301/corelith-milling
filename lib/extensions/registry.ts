import type { ClientBundleTemplateDefinition } from "@/lib/platform/client-templates";
import type { FeatureBundleDefinition, FeatureCatalogEntry } from "@/lib/platform/feature-catalog";
import { MANAGEMENT_GROUPS } from "@/lib/nav/management";
import type { NavGroupId, NavKid, NavNode } from "@/lib/nav/registry";
import type { FeatureRoleRegistration } from "@/lib/platform/vertical-role-registry";
import type { FeatureRouteEntry } from "@/lib/platform/gating/types";
import type { ReportDefinition, ReportLoader } from "@/lib/reports/types";
import type { VerticalProductBundleDefinition, VerticalProductId } from "@/lib/workspace-products";

import type { CorelithExtension, ExtensionNavAddition, ExtensionNavNode, ExtensionNavTarget } from "./types";

/**
 * Merges registered extensions into core's catalogues, and refuses any
 * contribution that steps outside its extension's namespace (see the table in
 * `./types.ts`).
 *
 * Each function takes core's own list and the extensions, and returns the
 * merged list; the catalogue modules call them once, at load, so every reader
 * of FEATURE_CATALOG, FEATURE_BUNDLES, the route lists and the templates sees
 * extensions without knowing they exist. A bad extension throws at load, which
 * fails the build, typecheck-time imports and the contract test.
 */

const ID = /^[a-z][a-z0-9-]{1,30}$/;

export class ExtensionError extends Error {
  constructor(extension: string, message: string) {
    super(`Extension "${extension}": ${message}`);
    this.name = "ExtensionError";
  }
}

function upperId(extension: CorelithExtension): string {
  return extension.id.toUpperCase().replace(/-/g, "_");
}

function ownsKey(extension: CorelithExtension, key: string): boolean {
  return key.startsWith(`${extension.id}.`) && key.length > extension.id.length + 1;
}

function ownsCode(extension: CorelithExtension, prefix: "ADDON" | "TEMPLATE", code: string): boolean {
  const base = `${prefix}_${upperId(extension)}`;
  return code === base || code.startsWith(`${base}_`);
}

function assertIds(extensions: readonly CorelithExtension[]): void {
  const seen = new Set<string>();
  for (const extension of extensions) {
    if (!ID.test(extension.id)) {
      throw new ExtensionError(extension.id, "the id must be lower-case letters, digits or \"-\", 2–31 characters");
    }
    if (seen.has(extension.id)) throw new ExtensionError(extension.id, "is registered twice");
    seen.add(extension.id);
  }
}

export function mergeFeatures(
  core: readonly FeatureCatalogEntry[],
  extensions: readonly CorelithExtension[],
): FeatureCatalogEntry[] {
  assertIds(extensions);
  const keys = new Set(core.map((feature) => feature.key));
  const merged = [...core];
  for (const extension of extensions) {
    for (const feature of extension.features) {
      if (!ownsKey(extension, feature.key)) {
        throw new ExtensionError(extension.id, `feature "${feature.key}" must start with "${extension.id}."`);
      }
      if (keys.has(feature.key)) throw new ExtensionError(extension.id, `feature "${feature.key}" is declared twice`);
      keys.add(feature.key);
      merged.push({ ...feature, domain: "extension" });
    }
  }
  return merged;
}

export function mergeFeatureDependencies(
  core: Readonly<Record<string, string[]>>,
  extensions: readonly CorelithExtension[],
): Record<string, string[]> {
  const merged: Record<string, string[]> = { ...core };
  for (const extension of extensions) {
    for (const [key, dependencies] of Object.entries(extension.featureDependencies ?? {})) {
      if (!ownsKey(extension, key)) {
        throw new ExtensionError(extension.id, `can only declare dependencies of its own features, not "${key}"`);
      }
      merged[key] = [...dependencies];
    }
  }
  return merged;
}

export function mergeBundles(
  core: readonly FeatureBundleDefinition[],
  extensions: readonly CorelithExtension[],
): FeatureBundleDefinition[] {
  const merged = [...core];
  const codes = new Set(core.map((bundle) => bundle.code));
  for (const extension of extensions) {
    for (const bundle of extension.bundles ?? []) {
      if (!ownsCode(extension, "ADDON", bundle.code)) {
        throw new ExtensionError(extension.id, `bundle "${bundle.code}" must be ADDON_${upperId(extension)} or start with ADDON_${upperId(extension)}_`);
      }
      if (codes.has(bundle.code)) throw new ExtensionError(extension.id, `bundle "${bundle.code}" is declared twice`);
      codes.add(bundle.code);
      merged.push({ ...bundle, features: [...bundle.features] });
    }
  }
  return merged;
}

export function mergeBundleDependencies(
  core: Readonly<Record<string, string[]>>,
  extensions: readonly CorelithExtension[],
): Record<string, string[]> {
  const merged: Record<string, string[]> = { ...core };
  for (const extension of extensions) {
    for (const [code, dependencies] of Object.entries(extension.bundleDependencies ?? {})) {
      if (!ownsCode(extension, "ADDON", code)) {
        throw new ExtensionError(extension.id, `can only declare dependencies of its own bundles, not "${code}"`);
      }
      merged[code] = [...dependencies];
    }
  }
  return merged;
}

function checkRoute(extension: CorelithExtension, scope: "page" | "api", prefix: string, featureKey: string): void {
  const root = scope === "page" ? `/${extension.id}` : `/api/${extension.id}/`;
  const inside = scope === "page" ? prefix === root || prefix.startsWith(`${root}/`) : prefix.startsWith(root);
  if (!inside) throw new ExtensionError(extension.id, `${scope} route "${prefix}" must be under "${root}"`);
  if (!ownsKey(extension, featureKey)) {
    throw new ExtensionError(extension.id, `route "${prefix}" must be gated on one of its own features, not "${featureKey}"`);
  }
}

export function mergeRoutes(
  core: readonly FeatureRouteEntry[],
  extensions: readonly CorelithExtension[],
  scope: "page" | "api",
): FeatureRouteEntry[] {
  const merged = [...core];
  for (const extension of extensions) {
    const rows = scope === "page" ? extension.routes?.pages : extension.routes?.apis;
    for (const row of rows ?? []) {
      checkRoute(extension, scope, row.prefix, row.featureKey);
      merged.push({ prefix: row.prefix, featureKey: row.featureKey, scope });
    }
  }
  return merged;
}

export function mergeTemplates(
  core: readonly ClientBundleTemplateDefinition[],
  extensions: readonly CorelithExtension[],
): ClientBundleTemplateDefinition[] {
  const merged = [...core];
  const codes = new Set(core.map((template) => template.code));
  for (const extension of extensions) {
    for (const template of extension.templates ?? []) {
      if (!ownsCode(extension, "TEMPLATE", template.code)) {
        throw new ExtensionError(extension.id, `template "${template.code}" must be TEMPLATE_${upperId(extension)} or start with TEMPLATE_${upperId(extension)}_`);
      }
      if (codes.has(template.code)) throw new ExtensionError(extension.id, `template "${template.code}" is declared twice`);
      codes.add(template.code);
      merged.push(template);
    }
  }
  return merged;
}

/** The sidebar group an extension owns, or one of its further groups by key. */
export function extensionGroupId(extension: Pick<CorelithExtension, "id">, key?: string): NavGroupId {
  return key ? `ext.${extension.id}.${key}` : `ext.${extension.id}`;
}

const GROUP_KEY = /^[a-z][a-z0-9-]{0,30}$/;

/** The core groups an extension may add rows to (`ExtensionNavTarget`); checked at load, as types do not survive to a fork's JSON. */
const NAV_TARGETS: ReadonlySet<string> = new Set<ExtensionNavTarget>([
  "tender",
  "crm",
  "campus",
  "huchu",
  "records",
  "stock",
  "assets",
  "payroll",
  "books",
  "people",
  "insights",
]);

function insideRoot(extension: CorelithExtension, href: string): boolean {
  const path = href.split("?")[0] ?? href;
  const root = `/${extension.id}`;
  return path === root || path.startsWith(`${root}/`);
}

const MANAGEMENT_HREF = new Map(MANAGEMENT_GROUPS.flatMap((group) => group.items.map((item) => [item.id, item.href] as const)));

function checkNavKid(extension: CorelithExtension, kid: NavKid, ids: Set<string>): void {
  if (!ownsKey(extension, kid.id)) {
    throw new ExtensionError(extension.id, `nav row "${kid.id}" must have an id starting "${extension.id}."`);
  }
  if (ids.has(kid.id)) throw new ExtensionError(extension.id, `nav row "${kid.id}" is declared twice`);
  ids.add(kid.id);
  if (kid.management !== undefined) {
    const href = MANAGEMENT_HREF.get(kid.management);
    if (!href) throw new ExtensionError(extension.id, `nav row "${kid.id}" opens Management row "${kid.management}", which does not exist`);
    if (kid.href !== href || kid.live?.length) {
      throw new ExtensionError(extension.id, `nav row "${kid.id}" opens Management row "${kid.management}", so its address must be "${href}"`);
    }
    return;
  }
  for (const href of [kid.href, ...(kid.live ?? [])]) {
    if (!insideRoot(extension, href)) {
      throw new ExtensionError(extension.id, `nav row "${kid.id}" points at "${href}", outside "/${extension.id}"`);
    }
  }
}

function checkNavNode(extension: CorelithExtension, node: ExtensionNavNode, ids: Set<string>): void {
  checkNavKid(extension, node, ids);
  for (const kid of node.views ?? node.kids ?? []) checkNavKid(extension, kid, ids);
}

/** Strips what only the registry reads, so a merged row is a plain `NavNode`. */
function navNode(node: ExtensionNavNode, group: NavGroupId): NavNode {
  const row: NavNode & Partial<Pick<ExtensionNavAddition, "into" | "under">> = { ...node, group };
  delete row.into;
  delete row.under;
  return row;
}

/**
 * Core's rows, then each extension's: its own group, its further groups, and
 * the rows it adds to core's groups (after core's rows, or as a child of the
 * core row it names). A core row is never changed except to gain a child.
 */
export function mergeNavNodes(core: readonly NavNode[], extensions: readonly CorelithExtension[]): NavNode[] {
  const merged = [...core];
  const coreIds = new Set(core.map((node) => node.id));
  const ids = new Set(core.flatMap((node) => [node.id, ...(node.kids ?? []).map((kid) => kid.id)]));
  for (const extension of extensions) {
    const nav = extension.nav;
    if (!nav) continue;
    for (const node of nav.nodes) {
      checkNavNode(extension, node, ids);
      merged.push(navNode(node, extensionGroupId(extension)));
    }
    const keys = new Set<string>();
    for (const group of nav.groups ?? []) {
      if (!GROUP_KEY.test(group.key)) {
        throw new ExtensionError(extension.id, `nav group "${group.key}" must be lower-case letters, digits or "-"`);
      }
      if (keys.has(group.key)) throw new ExtensionError(extension.id, `nav group "${group.key}" is declared twice`);
      keys.add(group.key);
      for (const node of group.nodes) {
        checkNavNode(extension, node, ids);
        merged.push(navNode(node, extensionGroupId(extension, group.key)));
      }
    }
    for (const addition of nav.additions ?? []) {
      if (!NAV_TARGETS.has(addition.into)) {
        throw new ExtensionError(extension.id, `nav row "${addition.id}" cannot join "${addition.into}"`);
      }
      checkNavNode(extension, addition, ids);
      if (addition.under === undefined) {
        merged.push(navNode(addition, addition.into));
        continue;
      }
      const at = merged.findIndex(
        (node) => node.id === addition.under && node.group === addition.into && coreIds.has(node.id),
      );
      if (at < 0) {
        throw new ExtensionError(extension.id, `nav row "${addition.id}" sits under "${addition.under}", which is not a core row in "${addition.into}"`);
      }
      if (addition.kids?.length) {
        throw new ExtensionError(extension.id, `nav row "${addition.id}" sits under a core row, so it cannot have children`);
      }
      const parent = merged[at]!;
      const { id, label, icon, href, badge, live, management } = addition;
      const child = { id, label, icon, href, badge, live, management };
      const kids = [...(parent.kids ?? []), child];
      const views = [...(parent.views ?? parent.kids ?? []), child];
      merged[at] = { ...parent, kids, views };
    }
  }
  return merged;
}

/**
 * Checks an extension's group order and trade words against the rows that
 * exist once every extension is merged: each id must name a group or row
 * that is drawn, and a group may be ordered once.
 */
export function checkNavLayout(nodes: readonly NavNode[], extensions: readonly CorelithExtension[]): void {
  const groups = new Set<string>([...NAV_TARGETS, "saved", ...extensionNavGroups(extensions).map((group) => group.id)]);
  const rows = new Set(nodes.flatMap((node) => [node.id, ...(node.kids ?? []).map((kid) => kid.id)]));
  for (const extension of extensions) {
    const nav = extension.nav;
    if (!nav) continue;
    const seen = new Set<string>();
    for (const id of nav.order ?? []) {
      if (!groups.has(id)) throw new ExtensionError(extension.id, `nav order names "${id}", which is not a sidebar group`);
      if (seen.has(id)) throw new ExtensionError(extension.id, `nav order names "${id}" twice`);
      seen.add(id);
    }
    for (const id of Object.keys(nav.labels?.groups ?? {})) {
      if (!groups.has(id)) throw new ExtensionError(extension.id, `nav labels name group "${id}", which is not a sidebar group`);
    }
    for (const id of Object.keys(nav.labels?.rows ?? {})) {
      if (!rows.has(id)) throw new ExtensionError(extension.id, `nav labels name row "${id}", which is not a sidebar row`);
    }
  }
}

function pathsOf(nodes: readonly ExtensionNavNode[]): string[] {
  return [
    ...new Set(
      nodes
        .flatMap((node) => [node, ...(node.kids ?? [])])
        .filter((kid) => !kid.management)
        .flatMap((kid) => [kid.href, ...(kid.live ?? [])])
        .map((href) => href.split("?")[0] ?? href),
    ),
  ];
}

/**
 * Every group an extension owns, in order: its id, heading and the addresses
 * that mean a workspace runs it. The extension's own group runs on anything
 * under `/<id>`; a further group runs on its own rows' addresses.
 */
export function extensionNavGroups(
  extensions: readonly CorelithExtension[],
): Array<{ id: NavGroupId; label: string; prefixes: string[] }> {
  return extensions.flatMap((extension) => {
    const nav = extension.nav;
    if (!nav) return [];
    return [
      { id: extensionGroupId(extension), label: nav.label, prefixes: [`/${extension.id}`] },
      ...(nav.groups ?? []).map((group) => ({
        id: extensionGroupId(extension, group.key),
        label: group.label,
        prefixes: pathsOf(group.nodes),
      })),
    ];
  });
}

/** The addresses an extension adds to each core group: a product group (the floor, the mine) runs when one of them opens. */
export function extensionNavAdditionPrefixes(extensions: readonly CorelithExtension[]): Array<[NavGroupId, string[]]> {
  return extensions.flatMap((extension) =>
    (extension.nav?.additions ?? []).map((addition): [NavGroupId, string[]] => [addition.into, pathsOf([addition])]),
  );
}

/** Every address an extension's sidebar can show, children, further groups, additions and `live` alternatives included. */
export function extensionNavAddresses(extensions: readonly CorelithExtension[]): string[] {
  return extensions.flatMap((extension) => {
    const nav = extension.nav;
    if (!nav) return [];
    const nodes = [...nav.nodes, ...(nav.groups ?? []).flatMap((group) => group.nodes), ...(nav.additions ?? [])];
    return nodes.flatMap((node) =>
      [node, ...(node.kids ?? [])].filter((kid) => !kid.management).flatMap((kid) => [kid.href, ...(kid.live ?? [])]),
    );
  });
}

/** Extension rows that open a Management row, address to row id: shown when that row is, not by the extension's features. */
export function extensionManagementLinks(extensions: readonly CorelithExtension[]): Map<string, string> {
  return new Map(
    extensions.flatMap((extension) => {
      const nav = extension.nav;
      if (!nav) return [];
      const nodes = [...nav.nodes, ...(nav.groups ?? []).flatMap((group) => group.nodes), ...(nav.additions ?? [])];
      return nodes
        .flatMap((node) => [node, ...(node.kids ?? [])])
        .flatMap((kid) => (kid.management ? [[kid.href, kid.management] as const] : []));
    }),
  );
}

/** The product bundle an extension owns. */
export function extensionProductId(extension: Pick<CorelithExtension, "id">): VerticalProductId {
  return `ext.${extension.id}`;
}

export function mergeProducts(
  core: readonly VerticalProductBundleDefinition[],
  extensions: readonly CorelithExtension[],
): VerticalProductBundleDefinition[] {
  const merged = [...core];
  for (const extension of extensions) {
    const product = extension.product;
    if (!product) continue;
    if (product.preferredHomeHref && !insideRoot(extension, product.preferredHomeHref)) {
      throw new ExtensionError(extension.id, `the product's home "${product.preferredHomeHref}" must be under "/${extension.id}"`);
    }
    merged.push({
      ...product,
      id: extensionProductId(extension),
      templateCodes: (extension.templates ?? []).map((template) => template.code),
    });
  }
  return merged;
}

/** The first registered extension with a product whose features this workspace holds, or null. */
export function extensionProductFor(
  extensions: readonly CorelithExtension[],
  enabledFeatures: readonly string[] | undefined,
): VerticalProductId | null {
  const held = (enabledFeatures ?? []).map((key) => key.trim().toLowerCase());
  const extension = extensions.find(
    (candidate) => candidate.product && held.some((key) => key.startsWith(`${candidate.id}.`)),
  );
  return extension ? extensionProductId(extension) : null;
}

export function mergeReports(
  core: readonly ReportDefinition[],
  extensions: readonly CorelithExtension[],
): ReportDefinition[] {
  const merged = [...core];
  const keys = new Set(core.map((report) => report.key));
  for (const extension of extensions) {
    for (const report of extension.reports ?? []) {
      if (!report.key.startsWith(`${extension.id}-`)) {
        throw new ExtensionError(extension.id, `report "${report.key}" must have a key starting "${extension.id}-"`);
      }
      if (keys.has(report.key)) throw new ExtensionError(extension.id, `report "${report.key}" is declared twice`);
      if (!report.featureKey || !ownsKey(extension, report.featureKey)) {
        throw new ExtensionError(extension.id, `report "${report.key}" must be gated on one of its own features`);
      }
      if (!insideRoot(extension, report.href)) {
        throw new ExtensionError(extension.id, `report "${report.key}" must be about a page under "/${extension.id}"`);
      }
      keys.add(report.key);
      merged.push(report);
    }
  }
  return merged;
}

/** Core's loaders and the extensions' (`extensions/server.ts`); an extension may not replace a core loader. */
export function mergeReportLoaders(
  core: Readonly<Record<string, ReportLoader>>,
  extensionLoaders: Readonly<Record<string, ReportLoader>>,
): Record<string, ReportLoader> {
  for (const key of Object.keys(extensionLoaders)) {
    if (core[key]) throw new ExtensionError(key.split("-")[0] ?? key, `loader "${key}" would replace a core report's`);
  }
  return { ...core, ...extensionLoaders };
}

export function mergeFeatureRoles(
  core: readonly FeatureRoleRegistration[],
  extensions: readonly CorelithExtension[],
): FeatureRoleRegistration[] {
  return [
    ...core,
    ...extensions
      .filter((extension) => extension.roles?.length)
      .map((extension) => ({ id: `ext.${extension.id}`, roles: [...extension.roles!], featurePrefixes: [`${extension.id}.`] })),
  ];
}

const CATEGORY = /^[A-Z][A-Z0-9_]{1,40}$/;

/**
 * A workspace's equipment categories with those of every extension whose
 * features it holds, each once, `OTHER` kept last.
 */
export function withExtensionEquipmentCategories(
  base: readonly string[],
  extensions: readonly CorelithExtension[],
  enabledFeatures: readonly string[] | undefined,
): string[] {
  const held = (enabledFeatures ?? []).map((key) => key.trim().toLowerCase());
  const added: string[] = [];
  for (const extension of extensions) {
    if (!held.some((key) => key.startsWith(`${extension.id}.`))) continue;
    for (const category of extension.defaults?.equipmentCategories ?? []) {
      if (!CATEGORY.test(category)) {
        throw new ExtensionError(extension.id, `equipment category "${category}" must be an upper-case code`);
      }
      added.push(category);
    }
  }
  const merged = [...base.filter((category) => category !== "OTHER"), ...added];
  const unique = [...new Set(merged)];
  return base.includes("OTHER") ? [...unique.filter((category) => category !== "OTHER"), "OTHER"] : unique;
}
