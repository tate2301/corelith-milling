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
};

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
}: ComposeArgs): ComposedGroup[] {
  const usual: NavGroupId[] = [...products.filter((id) => PRODUCT_GROUPS.includes(id)), ...SHARED_GROUP_ORDER];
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
      const resolvedViews = views.length > 1 ? views : [];
      items.push({
        ...node,
        href,
        label: labels[node.id] ?? node.label,
        views: resolvedViews,
        kids: resolvedViews,
      });
    }
    if (items.length > 0) groups.push({ id, label: groupLabels[id] ?? GROUP_LABEL[id], items });
  }
  return groups;
}
