import { registeredExtensions } from "@/extensions";
import { isRouteAllowedForRole } from "@/lib/auth-core/role-routes";
import {
  extensionManagementLinks,
  extensionNavAdditionPrefixes,
  extensionNavAddresses,
  extensionNavGroups,
} from "@/lib/extensions/registry";
import { isBillingAdmin } from "@/lib/platform/plans";
import { canRoleOpenRetailPath } from "@/lib/retail/nav";
import { schoolAccess } from "@/lib/schools/access";
import { isPortalUser } from "@/lib/platform/gating/portal-isolation";
import { getVisibleSettingsNavEntries } from "@/lib/settings/management-nav";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { navSections, schoolBandGrant } from "@/lib/navigation";
import { composeManagement, isManagementPath } from "./management";
import { canAccessRouteWithToken } from "@/lib/platform/gating/enforcer";
import { resolveAlternativeFeatureKeysForPath, resolveFeatureKeyForPath } from "@/lib/platform/gating/route-registry";
import { NAV_NODES } from "./registry";

import type { NavGroupId } from "./registry";

type Who = {
  role: string | null | undefined;
  enabledFeatures: string[] | undefined;
  workspaceProfile: string | null | undefined;
};

const pathOf = (href: string) => href.split("?")[0] ?? href;

/**
 * The rows the boards narrow by role, beyond the route table's limits (the
 * SB-* / RS-* boards): the People group draws for the owner, the manager and
 * the school's administrator — the bursar, the accountant and the teacher's
 * boards omit it. The pages keep their own gates; the tree only hides.
 */
const ROW_ROLE_PREFIXES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["/people", ["SUPERADMIN", "MANAGER", "SCHOOL_ADMIN"]],
];

function rowRolesAllow(path: string, role: string | null | undefined): boolean {
  for (const [prefix, roles] of ROW_ROLE_PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) {
      return roles.includes(String(role ?? "").trim().toUpperCase());
    }
  }
  return true;
}

/**
 * Every address this person may open, asked of the v3 registry.
 *
 * Each address the registry names — a row or one of its `live` alternates —
 * is gated on the checks that own it: the feature the route registry keys it
 * to (`canAccessRouteWithToken`, with the alternative keys), the role's route
 * limits (`isRouteAllowedForRole`), the retail permission matrix for
 * `/retail/*` rows (`canRoleOpenRetailPath`), and the campus persona grants
 * for `/schools/*` rows (`schoolAccess`, with the band each row falls back
 * to).
 *
 * The always rows are the slots that say Always (TR-slots): Home, My work and
 * Help for every signed-in person, Plans and apps for the billing
 * administrator (`isBillingAdmin`), and the Management entry — the settings
 * surface narrows itself per role.
 *
 * Taken across every workspace the tenant has, because the sidebar does not
 * split by product: features are the tenant's, so the union is the same for
 * each.
 */
export function visibleAddresses(who: Who): Set<string> {
  const seen = new Set<string>();
  for (const node of NAV_NODES) {
    for (const view of node.views ?? node.kids ?? []) {
      // A view that opens a Management row rides Management's own model —
      // the management-links channel in `canOpenFor` — never the registry's.
      if (view.management) continue;
      // The canonical href first, then the legacy `live` alternates. The
      // alternates alone would leave the destination's own address out of
      // the set — and the tree resolves canonically now (compose's `resolve`),
      // so a view whose alternates another row owns would be that row's twice.
      for (const candidate of [view.href, ...(view.live ?? [])]) {
        if (visible(candidate, who)) seen.add(candidate);
      }
    }
    if (node.management) continue;
    for (const candidate of [node.href, ...(node.live ?? [])]) {
      if (visible(candidate, who)) seen.add(candidate);
    }
  }
  for (const href of extensionNavAddresses(registeredExtensions)) {
    if (extensionAddressOpens(who, href)) seen.add(href);
  }
  return seen;
}

/**
 * The addresses that are always drawn, whatever the role or features
 * (TR-slots): Home, My work, Help, the Management entry — and Plans and apps
 * for the billing administrator.
 */
const ALWAYS_OPEN: ReadonlySet<string> = new Set(["/", "/work", "/help", "/management"]);

/** The gate one registry address passes: the checks that own it. */
function visible(href: string, who: Who): boolean {
  const path = pathOf(href);
  // The portal roles are refused before the always rows: a portal never draws
  // the Management entry, whatever TR-slots says is always open.
  if ((path === "/management" || path.startsWith("/management/")) && !managementAllows(who.role)) return false;
  if (ALWAYS_OPEN.has(path)) return true;
  if (path === "/plans") return isBillingAdmin(who.role);
  if (!rowRolesAllow(path, who.role)) return false;

  if (!canAccessRouteWithToken(path, who.enabledFeatures).allowed) return false;
  if (!isRouteAllowedForRole(who.role, path)) return false;
  if ((path === "/retail" || path.startsWith("/retail/")) && !canRoleOpenRetailPath(who.role, path, null)) return false;
  if ((path === "/schools" || path.startsWith("/schools/")) && !campusAllows(path, who.role)) return false;
  // A destination whose page is a thin redirect opens only when one of the
  // pages it serves opens — the route itself is ungated, and the page would
  // only bounce a person none of its views would have.
  const targets = PAGE_REDIRECTS[path];
  if (targets && !targets.some((target) => visible(target, who))) return false;
  return true;
}

/**
 * The destinations whose canonical page is a thin redirect (TR-destinations):
 * each maps to the pages it serves. A row shows when one of those opens for
 * this person — the redirect would answer nothing otherwise.
 */
const PAGE_REDIRECTS: Record<string, readonly string[]> = {
  "/records/customers": ["/retail/customers", "/crm/companies"],
  "/records/contacts": ["/crm/people"],
  "/records/statements": ["/books/customers"],
  "/records/suppliers": ["/retail/buying/suppliers", "/books/suppliers"],
  "/inventory": ["/retail/stock", "/retail/products"],
  "/buying": ["/retail/buying/orders", "/books/orders"],
};

/**
 * The campus persona grants, keyed by the address the grant is on: the school
 * section's own rows, with the band grant each falls back to. A role the
 * persona model does not describe is not refused by these grants — reading
 * that silence as "no" would empty the rail rather than tailor it.
 */
const CAMPUS_GRANTS = (() => {
  const section = navSections.find((section) => section.id === "schools");
  if (!section) return new Map<string, { resource: string; action: string }>();
  return new Map(
    section.items.map((item) => {
      const grant = item.grant ?? (item.group ? schoolBandGrant(item.group) : null);
      return [
        item.href.split("?")[0]!,
        grant ? { resource: grant.resource, action: grant.action ?? "view" } : null,
      ] as const;
    }),
  );
})();

function campusAllows(pathname: string, role: string | null | undefined): boolean {
  const grant = CAMPUS_GRANTS.get(pathname);
  if (!grant) return true;
  const access = schoolAccess(role);
  if (!access.persona) return true;
  return access.can(grant.resource as never, grant.action as never);
}

/**
 * The Management entry is not for the portal roles: the portal isolation
 * middleware redirects them from main routes to their portal, so the tree
 * never offers them a door that answers a redirect.
 */
function managementAllows(role: string | null | undefined): boolean {
  return !isPortalUser(role as never);
}

/**
 * An extension's row shows when the proxy would let this person in: the
 * address is gated on a feature (an ungated address never shows), the
 * workspace has it with its dependencies, and the role may reach it.
 */
function extensionAddressOpens(who: Who, href: string): boolean {
  const path = pathOf(href);
  if (!resolveFeatureKeyForPath(path)) return false;
  return canAccessRouteWithToken(path, who.enabledFeatures).allowed && isRouteAllowedForRole(who.role, path);
}

/**
 * The locked rows retired (TR-slots rule 3: no row is ever greyed, locked or
 * hinted — what is not owned is in the catalogue and nowhere else, at Plans
 * and apps › Discover). What is left of the price mechanism is the map the
 * owner's tree used to read: gone.
 */
const MANAGEMENT_LINKS = extensionManagementLinks(registeredExtensions);

/**
 * The extension rows that open a Management row this person may open: such a
 * row shows exactly when Management shows its row (`composeManagement`).
 */
function managementLinksOpen(who: Who, open: (href: string) => boolean): Set<string> {
  if (MANAGEMENT_LINKS.size === 0) return new Set();
  const settings = new Set(getVisibleSettingsNavEntries(who).map((entry) => entry.id));
  const rows = new Set(composeManagement({ settings, canOpen: open }).flatMap((group) => group.items.map((item) => item.id)));
  return new Set([...MANAGEMENT_LINKS].filter(([, id]) => rows.has(id)).map(([href]) => href));
}

/**
 * The addresses a Management row may be gated on: the surface's own pages
 * (`isManagementPath`) and Plans and apps — the billing administrator's
 * destination, which the surface carries but no product owns.
 */
function isManagementRowPath(path: string): boolean {
  return path === "/plans" || isManagementPath(path);
}

/** `canOpen` for `composeNav` and `composeManagement`: a page with a query is open when its path is. */
export function canOpenFor(who: Who): (href: string) => boolean {
  const open = visibleAddresses(who);
  const paths = new Set([...open].map(pathOf));
  // A Management row gated by its own address (Shop, People and pay — never
  // a registry row) opens when its address passes the same checks the
  // registry's rows pass. The fallback answers only those addresses: the
  // sidebar's product pages (an industry selector's probes, a redirect
  // target) stay answered by the registry alone, and a portal role —
  // refused by the shell's isolation before anything else — reaches none.
  const base = (href: string) => {
    if (open.has(href) || paths.has(pathOf(href))) return true;
    if (!isManagementRowPath(pathOf(href))) return false;
    // The SN boards: the address-backed rows (Shop, Finance's Books, People
    // and pay, CRM's settings) are the workspace's admins' — a cashier's tree
    // is Your account alone. A portal role is refused by the shell's
    // isolation before anything else.
    if (!isOrgAdminRole(who.role as never) || !managementAllows(who.role)) return false;
    return visible(href, who);
  };
  const management = managementLinksOpen(who, base);
  return (href) => base(href) || management.has(href);
}

const CORE_PRODUCT_PREFIXES: Array<[NavGroupId, string[]]> = [
  ["tender", ["/retail"]],
  ["crm", ["/crm"]],
  ["campus", ["/schools"]],
  ["huchu", ["/gold"]],
  ["assets", ["/maintenance"]],
  ["payroll", ["/payroll"]],
];

/**
 * The feature families that mean a workspace runs a product (the route
 * table's keys): `retail.*` is Retail's, `crm.*` the CRM's, and so on. An
 * address under a product's prefixes only *means* the product when the
 * feature that opens it is that product's own — `/retail/customers` opens
 * on `crm.customers`, so a CRM workspace is not running a shop, and a
 * school's `/retail/products` arrives on a `stores.*` key, so it is not
 * running a catalogue either.
 */
const PRODUCT_FEATURE_FAMILIES: Partial<Record<NavGroupId, readonly string[]>> = {
  tender: ["retail"],
  crm: ["crm"],
  campus: ["schools"],
  huchu: ["gold"],
  assets: ["maintenance"],
  payroll: ["payroll"],
};

/** The feature key that opens this address on its own, or null when none does. */
function loneGrantingKey(path: string): string | null {
  const keys = [resolveFeatureKeyForPath(path), ...resolveAlternativeFeatureKeysForPath(path)];
  for (const key of keys) {
    if (key && canAccessRouteWithToken(path, [key]).allowed) return key;
  }
  return null;
}

/** Each product group and the addresses that mean a workspace runs it; a row an extension adds to a core product group counts for it. */
const PRODUCT_PREFIXES: Array<[NavGroupId, string[]]> = [
  ...CORE_PRODUCT_PREFIXES.map(([id, prefixes]): [NavGroupId, string[]] => [
    id,
    [
      ...prefixes,
      ...extensionNavAdditionPrefixes(registeredExtensions)
        .filter(([group]) => group === id)
        .flatMap(([, paths]) => paths),
    ],
  ]),
  ...extensionNavGroups(registeredExtensions).map(({ id, prefixes }): [NavGroupId, string[]] => [id, prefixes]),
];

/**
 * The product groups this person's workspace runs, the tenant's own first.
 * `profile` is the stored workspace profile (SCHOOLS, GOLD_MINE, RETAIL, ...).
 * A registered extension's group is the tenant's own when no core profile
 * claims the workspace: a fork cell runs its vertical on a GENERAL profile.
 */
export function productGroupsFor(open: Set<string>, profile: string | null | undefined): NavGroupId[] {
  const own: Record<string, NavGroupId> = { SCHOOLS: "campus", GOLD_MINE: "huchu", RETAIL: "tender" };
  const paths = [...open].map(pathOf);
  const running = PRODUCT_PREFIXES.filter(([id, prefixes]) =>
    paths.some((path) => {
      const prefix = prefixes.find((candidate) => path === candidate || path.startsWith(`${candidate}/`));
      if (!prefix) return false;
      // An address the route table keys to another product's feature does not
      // mean this product runs (see PRODUCT_FEATURE_FAMILIES): a CRM
      // workspace opens `/retail/customers` on `crm.customers`, and a school
      // opens `/retail/products` on a `stores.*` key.
      const families = PRODUCT_FEATURE_FAMILIES[id];
      if (!families) return true;
      const key = loneGrantingKey(path);
      if (!key) return true;
      return families.includes(key.split(".")[0] ?? key);
    }),
  ).map(([id]) => id);
  const first = own[String(profile ?? "").toUpperCase()] ?? running.find((id) => id.startsWith("ext."));
  return first && running.includes(first) ? [first, ...running.filter((id) => id !== first)] : running;
}

export type NavLayout = {
  products: NavGroupId[];
  order: NavGroupId[];
  labels: Record<string, string>;
  groupLabels: Partial<Record<NavGroupId, string>>;
};

/**
 * How this workspace's sidebar is laid out: its product groups and, when an
 * extension's product is the tenant's own, that extension's group order and
 * trade words (`nav.order`, `nav.labels`). What shows is still `canOpen`'s.
 */
export function navLayoutFor(open: Set<string>, profile: string | null | undefined): NavLayout {
  const products = productGroupsFor(open, profile);
  const own = registeredExtensions.find((extension) => products[0] === `ext.${extension.id}`);
  return {
    products,
    order: [...(own?.nav?.order ?? [])],
    labels: { ...own?.nav?.labels?.rows },
    groupLabels: { ...own?.nav?.labels?.groups },
  };
}
