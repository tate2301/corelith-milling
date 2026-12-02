import {
  EXTENSION_NAV_GROUPS,
  PRODUCT_TO_NAV_GROUP,
  VERTICAL_NAV_GROUPS,
} from "@/lib/workspace-products";

import {
  GROUP_LABEL,
  NAV_NODES,
  PRODUCT_GROUPS,
  SHARED_GROUP_ORDER,
  type NavGroupId,
  type NavKid,
  type NavNode,
  type NavView,
} from "./registry";

export { EXTENSION_NAV_GROUPS, VERTICAL_NAV_GROUPS };

/** `lock` is the plan's price where the workspace does not have the page: it shows once, locked, and opens what the plan adds. */
export type ComposedView = NavView & { href: string };
export type ComposedKid = ComposedView;
export type ComposedNode = Omit<NavNode, "views" | "kids"> & {
  href: string;
  views?: ComposedView[];
  kids: ComposedKid[];
};
export type ComposedGroup = { id: NavGroupId; label: string; items: ComposedNode[] };

export type ComposeArgs = {
  /**
   * Whether this person may open an address: the workspace has the feature
   * for it and their role may reach it. The existing checks, asked of the
   * address (`gate.ts`). The server still refuses on its own; hiding a row is
   * never the check.
   */
  canOpen: (href: string) => boolean;
  /** The product groups the workspace runs, in the order it wants them. */
  products?: readonly NavGroupId[];
  /** A trade's own words for a node or a child, by id. */
  labels?: Record<string, string>;
  groupLabels?: Partial<Record<NavGroupId, string>>;
  /**
   * The groups in the order the workspace wants them, where it wants its own
   * (an extension's `nav.order`). Groups it leaves out follow in core's order;
   * the top rows stay first.
   */
  order?: readonly NavGroupId[];
  nodes?: readonly NavNode[];
  /**
   * Active industry context (Phase 3).
   * E.g. "overview" (omits vertical industry blocks), or a specific industry
   * group like "huchu", "tender", "campus" (or product ID "gold-operations", etc.).
   */
  context?: string | null;
};

export function normalizeContext(context?: string | null): string | null {
  if (!context) return null;
  const c = context.trim().toLowerCase();
  if (c === "overview" || c === "company-overview" || c === "company overview") return "overview";
  if (c === "huchu" || c === "gold-operations" || c === "the mine" || c === "mine" || c === "gold") return "huchu";
  if (c === "tender" || c === "retail-operations" || c === "the floor" || c === "floor" || c === "retail") return "tender";
  if (c === "campus" || c === "school-operations" || c === "school" || c === "schools") return "campus";
  return c;
}

/** The first address a page has that this person may open, or null. */
function resolve(node: NavKid, canOpen: (href: string) => boolean): string | null {
  for (const candidate of node.live ?? [node.href]) {
    if (canOpen(candidate)) return candidate;
  }
  return null;
}

/**
 * The sidebar for one person: ordered groups, the nodes they may open, each
 * with the children they may open.
 *
 * Nothing is greyed out: a page the workspace has not bought, or the person
 * may not open, is not in the result. A parent shows when it opens or when
 * any child does. One visible child adds nothing, so the parent opens it and
 * the child is dropped. A group with nothing in it is dropped.
 */
export function composeNav({
  canOpen,
  products = PRODUCT_GROUPS,
  labels = {},
  groupLabels = {},
  order: wanted = [],
  nodes = NAV_NODES,
  context,
}: ComposeArgs): ComposedGroup[] {
  const normContext = normalizeContext(context);
  let effectiveProducts = products;
  if (normContext === "overview") {
    effectiveProducts = products.filter((id) => !VERTICAL_NAV_GROUPS.includes(id));
  } else if (normContext) {
    const targetGroup = PRODUCT_TO_NAV_GROUP[normContext] ?? (normContext as NavGroupId);
    if (VERTICAL_NAV_GROUPS.includes(targetGroup) || targetGroup.startsWith("ext.")) {
      effectiveProducts = products.filter(
        (id) => !VERTICAL_NAV_GROUPS.includes(id) || id === targetGroup,
      );
    }
  }

  const usual: NavGroupId[] = [...effectiveProducts.filter((id) => PRODUCT_GROUPS.includes(id)), ...SHARED_GROUP_ORDER];
  const first = wanted.filter((id) => usual.includes(id));
  const order: NavGroupId[] = ["top", ...first, ...usual.filter((id) => !first.includes(id))];
  const groups: ComposedGroup[] = [];
  for (const id of order) {
    const items: ComposedNode[] = [];
    for (const node of nodes) {
      if (node.group !== id) continue;
      const rawViews = node.views ?? node.kids ?? [];
      const views: ComposedView[] = [];
      for (const view of rawViews) {
        const href = resolve(view, canOpen);
        if (href) views.push({ ...view, href, label: labels[view.id] ?? view.label });
      }
      const own = resolve(node, canOpen);
      if (!own && views.length === 0) continue;
      const href = own ?? views[0]!.href;
      // Rule 1: The tree opens at most six views under a row.
      const resolvedViews = (views.length > 1 ? views : []).slice(0, 6);
      items.push({
        ...node,
        href,
        label: labels[node.id] ?? node.label,
        views: resolvedViews,
        kids: resolvedViews,
      });
    }
    if (items.length > 0) {
      const defaultLabel = groupLabels[id] ?? GROUP_LABEL[id] ?? "";
      // Rule 2: A group heading exists only for two rows or more. One row alone loses its heading.
      const label = items.length === 1 ? "" : defaultLabel;
      groups.push({ id, label, items });
    }
  }
  moveCustomersToIndustry(groups, canOpen);
  moveRetailsRowsToIndustry(groups);
  return groups;
}

/**
 * Products is Retail's row (PL-law §14). The registry keys it to the shared
 * Stock and buying group; when the workspace runs Retail, the row rides the
 * Retail group, and the shared group keeps Inventory and Buying.
 */
function moveRetailsRowsToIndustry(groups: ComposedGroup[]): void {
  const tender = groups.find((group) => group.id === "tender");
  const stock = groups.find((group) => group.id === "stock");
  if (!tender || !stock) return;
  const rider = stock.items.find((node) => node.id === "products");
  if (!rider) return;
  stock.items = stock.items.filter((node) => node !== rider);
  // The boards draw it after the industry's own rows.
  tender.items.push(rider);
}

/**
 * Customers live in Sales, or in the industry where Sales is not owned
 * (TR-slots slot 6). The registry keys the Customers row to the Sales group,
 * because that is where it lives for a CRM workspace; when the workspace does
 * not run Sales, the row rides inside the current industry's own group —
 * a shop's tree draws Customers in Retail — and in the company overview, which
 * draws no industry group, it does not render at all.
 */
function moveCustomersToIndustry(groups: ComposedGroup[], canOpen: (href: string) => boolean): void {
  // Sales is owned when the person may open one of its own rows — a CRM tree
  // draws Customers in Sales. A workspace without the CRM features draws only
  // the Customers row from this group, and the boards move it into the
  // industry's own group.
  const salesGroup = groups.find((group) => group.id === "crm");
  if (salesGroup) {
    const owned = salesGroup.items.filter((node) => node.id !== "customers");
    if (owned.length > 0) return;
  }
  const industry = groups.find((group) => VERTICAL_NAV_GROUPS.includes(group.id) && !group.id.startsWith("ext."));
  if (!industry) return;
  const customers = NAV_NODES.find((node) => node.group === "crm" && node.id === "customers");
  if (!customers) return;
  const resolved = resolve(customers, canOpen);
  if (!resolved) return;
  // Confirmed: the row leaves Sales' group and rides the industry's. An empty
  // group does not render (compose drops it on the pass through groups).
  if (salesGroup) groups.splice(groups.indexOf(salesGroup), 1);
  industry.items.push({
    ...customers,
    href: resolved,
    views: [],
    kids: [],
  });
  // The boards draw it after the industry's own rows.
  industry.items.sort((a, b) => (a.id === "customers" ? 1 : b.id === "customers" ? -1 : 0));
}
