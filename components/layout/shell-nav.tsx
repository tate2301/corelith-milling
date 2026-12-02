"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { registeredExtensions } from "@/extensions";
import { fetchJson } from "@/lib/api-client";
import type { NavItem } from "@/lib/navigation";
import { isRouteAllowedForRole } from "@/lib/auth-core/role-routes";
import { GearSix } from "@/lib/icons";
import { logoInitials } from "@/lib/nav/initials";
import { canOpenFor, lockedAddresses, navLayoutFor, visibleAddresses } from "@/lib/nav/gate";
import { isBillingAdmin } from "@/lib/platform/plans";
import { composeNav, type ComposedGroup } from "@/lib/nav/compose";
import { activeNav, type ActiveNav } from "@/lib/nav/match";
import {
  activeManagementItem,
  composeManagement,
  isManagementPath,
  type ManagementGroup,
} from "@/lib/nav/management";
import { getVisibleSettingsNavEntries } from "@/lib/settings/management-nav";
import {
  canRoleOpenRetailPath,
  hiddenRetailNavHrefs,
  retailNavItemForPath,
  type RetailNavCondition,
} from "@/lib/retail/nav";
import { RESOURCE_LABELS } from "@/lib/retail/permission-matrix";
import { getWorkspaceSidebarModel } from "@/lib/workspaces";
import type { EligibleIndustry } from "@/lib/workspace-products";
import { BUILD_HOME_KEY, fetchBuildHome } from "@/components/build/build-data";

/** The workspace's name and branding, resolved on the server by the root layout. */
export type WorkspaceBrand = {
  name: string;
  logoUrl: string | null;
  /** `CompanyBranding.legalName`, which the logo tile's initials are read from. */
  legalName: string | null;
};

/** The shop facts retail nav items wait on (`RetailNavItem.when`). */
export type ShopConditions = Partial<Record<RetailNavCondition, boolean>>;

export const NAV_BADGES_KEY = ["nav-badges"] as const;
/** Books' row figures (`GET /api/books/nav`), under the same key so a change refreshes both. */
const BOOKS_BADGES_KEY = [...NAV_BADGES_KEY, "books"] as const;
/** The registered extensions' row figures, start page and phone bar, under the same key so a change refreshes them. */
const EXTENSION_NAV_KEY = [...NAV_BADGES_KEY, "extensions"] as const;
/** My work's count of what needs this person (`GET /api/nav/badges`), under the same key. */
const WORK_BADGES_KEY = [...NAV_BADGES_KEY, "work"] as const;

const NO_BADGES: Record<string, string> = {};

/**
 * The Management surface (`ManagementShell`, its own settings rail): the gear
 * at the foot of the rail and the shelf row above it, in every workspace.
 */
export const MANAGEMENT_NAV_ITEM: NavItem = {
  href: "/management/master-data",
  label: "Management",
  icon: GearSix,
};
const noopSubscribe = () => () => {};

export type ShellNav = {
  /** The address of the sidebar row this page is in, or null. */
  activeHref: string | null;
  /** Management, for every role allowed to open it: where its gear goes. */
  management: NavItem | null;
  /** Management's tree for this person (`lib/nav/management.ts`). */
  managementGroups: ManagementGroup[];
  /** The page is one of Management's: the sidebar draws Management's tree in its place. */
  inManagement: boolean;
  /** The Management row this page is, or null. */
  managementActive: string | null;
  /**
   * Where the owner adds what the workspace has not bought (Parts.dc.html):
   * pages the plan leaves out are not in the sidebar, greyed or otherwise, and
   * the owner sees one row that adds them. Null for everyone else.
   */
  addHref: string | null;
  /** Figures a Management page has already loaded, for its rows, by settings entry id (`SettingsFrame`'s `railCounts`). */
  managementCounts: Record<string, number>;
  setManagementCounts: (counts: Record<string, number> | null) => void;
  /** The sidebar for this person (`lib/nav`): what they may open, in groups. */
  groups: ComposedGroup[];
  /** The node, and child, this page is in `groups`. */
  active: ActiveNav | null;
  /**
   * The header's title when the page sets none (00-foundations 5.3.5): the
   * current row's label, or the label of the retail page's item when this
   * person cannot see it (a refused page is still named for what it is).
   */
  pageLabel: string | null;
  /** The name of the sidebar icon for this page (`NAV_ICONS`), or null. */
  pageIcon: string | null;
  /** The page is "not found": it names itself, and no nav item is current. */
  setNotFound: (notFound: boolean) => void;
  /** The session is still loading on a retail page: nothing is drawn yet. */
  pending: boolean;
  /**
   * The signed-in role may not open this retail page: its nav item's
   * `requires` (00-foundations 5.3.4) refuse them. The page is not drawn.
   */
  refused: boolean;
  /**
   * What the refusal names: the matrix's label for the page's first required
   * resource ("the fiscal device"), so the page says the sentence its API
   * refuses with (`retailPermissionDenial`), not the nav label.
   */
  refusalNoun: string;
  /** Where this person's workspace starts, for the refusal's way out. */
  homeHref: string;
  /** The rows an extension puts on this person's phone bar, by id, or null for the usual first four. */
  phoneRows: string[] | null;
  badges: Record<string, string>;
  companyName: string;
  initials: string;
  logoUrl: string | null;
  /** Eligible industries this person may open in this workspace (Phase 3 & 4). */
  eligibleIndustries: EligibleIndustry[];
  /** Active industry context (Phase 3 & 4). */
  activeContext: string | null;
  /** Sets the active industry context. */
  setActiveContext: (ctx: string | null) => void;
  /** Whether this person may see Plans and apps in Slot 8. */
  showPlans: boolean;
};

const ShellNavContext = React.createContext<ShellNav | null>(null);

/**
 * The workspace's brand, for surfaces drawn outside the shell's navigation
 * (Management's full-page surface) that still name the workspace: "Back to
 * Floorcode". Provided by `AppShell` around every route.
 */
export const WorkspaceBrandContext = React.createContext<WorkspaceBrand | null>(null);

/** The workspace's name as the shell shows it, or null where it is not known. */
export function useWorkspaceName(): string | null {
  const nav = React.useContext(ShellNavContext);
  const brand = React.useContext(WorkspaceBrandContext);
  return nav?.companyName ?? brand?.name ?? null;
}

/**
 * The navigation every part of the shell reads: the sidebar, the page header's
 * title fallback and the phone bar. Worked out once per render of the shell.
 */
export function ShellNavProvider({
  brand,
  shopConditions = null,
  children,
}: {
  brand?: WorkspaceBrand | null;
  /** The shop facts as the server found them, so its HTML and the first client render agree. */
  shopConditions?: ShopConditions | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { data: session, status: sessionStatus } = useSession();
  const user = session?.user as
    | { role?: string; enabledFeatures?: string[]; workspaceProfile?: string; companySlug?: string }
    | undefined;
  const role = user?.role;
  const enabledFeatures = React.useMemo(() => user?.enabledFeatures, [user?.enabledFeatures]);
  const workspaceProfile = user?.workspaceProfile;

  const modelArgs = React.useMemo(
    () => ({ role, enabledFeatures, workspaceProfile }),
    [enabledFeatures, role, workspaceProfile],
  );

  // What this person may open, from the checks the platform already has
  // (`lib/nav/gate.ts`), and the tenant's own front door for the refusal's way out.
  const open = React.useMemo(() => visibleAddresses(modelArgs), [modelArgs]);
  const front = React.useMemo(() => getWorkspaceSidebarModel(modelArgs), [modelArgs]);

  // The figures beside panel items (00-foundations 4.3), and the shop facts
  // some items wait on. Cached for a minute, refetched on focus, and
  // refreshed after any change the person makes.
  const hasRetail = React.useMemo(() => [...open].some((href) => href.startsWith("/retail")), [open]);
  const badgesQuery = useQuery({
    queryKey: NAV_BADGES_KEY,
    queryFn: () =>
      fetchJson<{ badges: Record<string, string>; conditions?: ShopConditions }>("/api/v2/retail/nav/badges"),
    enabled: hasRetail,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const hasBooks = React.useMemo(() => [...open].some((href) => href.startsWith("/books")), [open]);
  const booksQuery = useQuery({
    queryKey: BOOKS_BADGES_KEY,
    queryFn: () => fetchJson<{ badges: Record<string, string> }>("/api/books/nav"),
    enabled: hasBooks,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  // My work's count of what needs this person (P7-02): the row belongs to
  // everyone, so the query runs whenever the session is known.
  const workBadgesQuery = useQuery({
    queryKey: WORK_BADGES_KEY,
    queryFn: () => fetchJson<{ badges: Record<string, string> }>("/api/nav/badges"),
    enabled: sessionStatus === "authenticated",
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  // What registered extensions add: counts on their rows, this person's start
  // page and phone bar (`/api/extensions/nav`). Nothing to ask without one.
  const hasExtensions = registeredExtensions.length > 0;
  const extensionQuery = useQuery({
    queryKey: EXTENSION_NAV_KEY,
    queryFn: () => fetchJson<{ badges: Record<string, string>; home: string | null; phone: string[]; hidden?: string[] }>("/api/extensions/nav"),
    enabled: hasExtensions && sessionStatus === "authenticated",
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  // Build's rows count what each holds, while Build is the page's module.
  const onBuild = pathname === "/build" || pathname.startsWith("/build/");
  const buildQuery = useQuery({
    queryKey: BUILD_HOME_KEY,
    queryFn: fetchBuildHome,
    enabled: onBuild,
    staleTime: 60_000,
  });

  // The query cache outlives the page (it is persisted for offline use), so
  // what it holds is read after hydration rather than diverging from the
  // server's HTML: until then the panel draws the facts the server found.
  const mounted = React.useSyncExternalStore(noopSubscribe, () => true, () => false);
  const conditions = (mounted ? badgesQuery.data?.conditions : undefined) ?? shopConditions;
  const retailBadges = mounted ? badgesQuery.data?.badges : undefined;
  const booksBadges = mounted ? booksQuery.data?.badges : undefined;
  const workBadges = mounted ? workBadgesQuery.data?.badges : undefined;
  const buildBadges = mounted && onBuild ? buildQuery.data?.badges : undefined;
  const extensionNav = mounted ? extensionQuery.data : undefined;
  const extensionBadges = extensionNav?.badges;
  // The extensions' rows this person does not work with (their pages keep their own gates).
  const extensionHidden = extensionNav?.hidden;
  const badges = React.useMemo(
    () =>
      retailBadges || booksBadges || buildBadges || extensionBadges || workBadges
        ? { ...retailBadges, ...booksBadges, ...buildBadges, ...extensionBadges, ...workBadges }
        : NO_BADGES,
    [booksBadges, buildBadges, extensionBadges, retailBadges, workBadges],
  );

  // Management: the one sanctioned swap. Its rows keep the gates they had.
  const managementGroups = React.useMemo(() => {
    const allowed = canOpenFor(modelArgs);
    const settings = new Set(getVisibleSettingsNavEntries(modelArgs).map((entry) => entry.id));
    return composeManagement({ settings, canOpen: allowed });
  }, [modelArgs]);
  // The sidebar: one tree for the whole platform, from what this person may
  // open. A retail page whose shop condition does not hold, or that waits on a
  // badge it has not got, is not offered, unless it is the page they are on.
  const [notFound, setNotFound] = React.useState(false);
  const [activeContext, setActiveContext] = React.useState<string | null>(
    searchParams?.get("context") ?? null,
  );
  const { groups, active } = React.useMemo(() => {
    // What the workspace's plan does not include is not in the sidebar at all
    // (Model rule 05); the owner's one row adds it (`addHref`).
    const may = canOpenFor(modelArgs);
    const locks = lockedAddresses(modelArgs);
    const leftOut = new Set(extensionHidden ?? []);
    const allowed = (href: string) => may(href) && !locks.has(href.split("?")[0] ?? href) && !leftOut.has(href);
    const unmet = hiddenRetailNavHrefs(conditions, badges);
    const layout = navLayoutFor(open, workspaceProfile);
    const here = activeNav(composeNav({ canOpen: allowed, context: activeContext, ...layout }), pathname, searchParams);
    const composed = composeNav({
      canOpen: (href) => allowed(href) && (!unmet.has(href) || href === here?.href),
      context: activeContext,
      ...layout,
    });
    return { groups: composed, active: notFound ? null : activeNav(composed, pathname, searchParams) };
  }, [activeContext, badges, conditions, extensionHidden, modelArgs, notFound, open, pathname, searchParams, workspaceProfile]);
  const activeHref = active?.href ?? null;

  const inManagement = isManagementPath(pathname, searchParams);
  const [managementCounts, setCounts] = React.useState<Record<string, number>>({});
  const setManagementCounts = React.useCallback((counts: Record<string, number> | null) => {
    setCounts((current) => {
      const next = counts ?? {};
      const same = Object.keys(next).length === Object.keys(current).length && Object.entries(next).every(([key, value]) => current[key] === value);
      return same ? current : next;
    });
  }, []);
  const addHref = React.useMemo(
    () => (role === "SUPERADMIN" && lockedAddresses(modelArgs).size > 0 ? "/plans" : null),
    [modelArgs, role],
  );
  // Plans and apps is the billing administrator's destination (TR-destinations):
  // gated by the billing_admin authority alone, never by an app's feature gates.
  const showPlans = React.useMemo(() => isBillingAdmin(role), [role]);
  const managementActive = React.useMemo(
    () => (inManagement ? activeManagementItem(managementGroups, pathname, searchParams) : null),
    [inManagement, managementGroups, pathname, searchParams],
  );

  // Every retail page is known, visible or not, so a page whose item this
  // role cannot see lights nothing rather than its nearest visible ancestor.
  // A path that does not exist names no nav item, even when an item's href is
  // a prefix of it (`/retail/stock/count` is not On hand).
  const pageItem = React.useMemo(
    () => (notFound ? null : retailNavItemForPath(pathname, searchParams)),
    [notFound, pathname, searchParams],
  );
  // Until the session is known nobody can say whether the page is this
  // person's, so it is not drawn: its queries would fire and be refused.
  const isRetailPage = pathname === "/retail" || pathname.startsWith("/retail/");
  const pending = isRetailPage && sessionStatus === "loading";
  const refused =
    sessionStatus === "authenticated" && !canRoleOpenRetailPath(role, pathname, searchParams);
  const refusalNoun = pageItem ? RESOURCE_LABELS[pageItem.requires[0][0]] : "this page";
  React.useEffect(() => {
    if (!hasRetail && !hasBooks && !hasExtensions) return;
    return queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "success") {
        void queryClient.invalidateQueries({ queryKey: NAV_BADGES_KEY });
      }
    });
  }, [hasBooks, hasExtensions, hasRetail, queryClient]);

  const companyName = brand?.name ?? front.workspaceLabel;
  const value = React.useMemo<ShellNav>(
    () => ({
      activeHref,
      management:
        managementGroups.some((group) => group.id !== "account") && isRouteAllowedForRole(role, MANAGEMENT_NAV_ITEM.href)
          ? { ...MANAGEMENT_NAV_ITEM, href: managementGroups[0]!.items[0]!.href }
          : null,
      managementGroups,
      inManagement,
      managementActive,
      addHref,
      managementCounts,
      setManagementCounts,
      groups,
      active,
      pageLabel: active?.label ?? pageItem?.label ?? null,
      pageIcon: active?.icon ?? null,
      setNotFound,
      pending,
      refused,
      refusalNoun,
      homeHref: extensionNav?.home ?? front.homeHref,
      phoneRows: extensionNav?.phone.length ? extensionNav.phone : null,
      badges,
      companyName,
      initials: logoInitials(brand?.legalName, companyName),
      logoUrl: brand?.logoUrl ?? null,
      eligibleIndustries: front.eligibleIndustries,
      activeContext,
      setActiveContext,
      showPlans,
    }),
    [active, activeHref, activeContext, addHref, badges, extensionNav, managementCounts, setManagementCounts, brand, companyName, front, groups, inManagement, managementActive, managementGroups, pageItem, pending, refused, refusalNoun, role, showPlans],
  );

  return <ShellNavContext.Provider value={value}>{children}</ShellNavContext.Provider>;
}

/**
 * Marks the page as "not found" while it is mounted: the header reads its own
 * title and no nav item is current.
 */
export function useNotFoundPage() {
  const setNotFound = React.useContext(ShellNavContext)?.setNotFound;
  React.useEffect(() => {
    if (!setNotFound) return;
    setNotFound(true);
    return () => setNotFound(false);
  }, [setNotFound]);
}

/** The shell's navigation, or null outside the shell (sign-in, portals). */
export function useOptionalShellNav(): ShellNav | null {
  return React.useContext(ShellNavContext);
}

/** The shell's nav, or null outside the workspace shell (the admin portal). */
export function useShellNavIfAny(): ShellNav | null {
  return React.useContext(ShellNavContext);
}

export function useShellNav(): ShellNav {
  const context = React.useContext(ShellNavContext);
  if (!context) throw new Error("useShellNav must be used within ShellNavProvider");
  return context;
}
