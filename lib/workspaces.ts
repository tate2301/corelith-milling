import { canViewAccountingHref } from "@/lib/accounting/visibility";
import { BOOKS_TIER_PRICE, booksTierForPath, hasBooksTier } from "@/lib/books/tiers";
import { buildProvisions, type BuildProvisions } from "@/lib/build/provision";
import { hasRole } from "@/lib/roles";
import type { BuildNavItem, NavGroup, NavItem, NavSection } from "@/lib/navigation";
import {
  EXPLORE_NAV_ITEMS,
  getNavSectionsForRole,
  navSections,
  REPORTS_NAV_GROUPS,
  REPORTS_NAV_HREFS,
  schoolBandGrant,
  VANE_NAV_ITEMS,
} from "@/lib/navigation";
import { normalizeFeatureKey } from "@/lib/platform/gating/catalog-utils";
import { filterNavSectionsByEnabledFeatures } from "@/lib/platform/gating/nav-filter";
import type { PersonaCode } from "@/lib/platform/personas";
import { getPrimaryQuickActions } from "@/lib/primary-actions";
import { RETAIL_NAV_MODULES, roleMeetsRetailRequires } from "@/lib/retail/nav";
import type { RetailAction, RetailResource } from "@/lib/retail/permission-matrix";
import { schoolAccess } from "@/lib/schools/access";
import {
  deriveEligibleIndustries,
  type EligibleIndustry,
  inferWorkspaceProfileFromEnabledFeatures,
  normalizeWorkspaceProfileInput,
  resolveWorkspaceVerticalProductBundle,
  type VerticalProductBundleDefinition,
  type VerticalProductId,
  WORKSPACE_PROFILES,
  type WorkspaceModuleId,
  type WorkspaceProfile,
} from "@/lib/workspace-products";
import {
  Buildings,
  Dashboard,
  Funnel,
  Gem,
  FileText,
  MedusaAcademicCapIcon,
  MedusaBuildingStorefrontIcon,
  Payments,
  type LucideIcon,
} from "@/lib/icons";
import { getVisibleManagementModuleItems, isSettingsSurfacePath } from "@/lib/settings/management-nav";
import { reportCatalog } from "@/lib/reports/catalog";
import { REPORT_DEFINITIONS } from "@/lib/reports/registry";
import { isRouteAllowedForRole } from "@/lib/auth-core/role-routes";

export { WORKSPACE_PROFILES };
export type { WorkspaceModuleId, WorkspaceProfile };

export type WorkspaceSectionGroup = "primary" | "additional";

export type WorkspaceNavSection = NavSection & {
  workspaceGroup?: WorkspaceSectionGroup;
};

export type WorkspaceSidebarModel = {
  homeHref: string;
  homeLabel: string;
  workspaceLabel: string;
  workspaceIcon: LucideIcon;
  quickActions: NavItem[];
  sections: WorkspaceNavSection[];
  /** Help: the shelf at the foot of the panel, above Management. */
  supportItems: NavItem[];
  /** Every workspace this person can switch to. One entry means no switcher. */
  workspaces: WorkspaceOption[];
  /** The one the sections above were built for. */
  activeWorkspaceId: string;
  /** Primary industry product identity (Phase 3). */
  primaryIndustryProduct: VerticalProductId;
  /** Eligible industries this person may open in this workspace (Phase 3). */
  eligibleIndustries: EligibleIndustry[];
  /** Current active industry context, if specified (Phase 3). */
  currentContext?: string;
};

export type WorkspaceModelArgs = {
  role: string | null | undefined;
  enabledFeatures: string[] | undefined;
  workspaceProfile: string | null | undefined;
  /**
   * Which of a multi-workspace tenant's workspaces is being looked at.
   *
   * Ignored where the tenant has only one, which is nearly all of them. The
   * choice is a per-person preference rather than a fact about the company, so
   * it is held by the rail and passed down, not stored on the session.
   */
  activeWorkspaceId?: string | null;
  /**
   * Industry context for multi-industry switching (e.g. "overview", "huchu", "tender", "campus").
   */
  context?: string | null;
};

type WorkspaceBuildContext = WorkspaceModelArgs & {
  visibleNavSections: NavSection[];
  navSectionById: Map<string, NavSection>;
};

type WorkspaceModuleDefinition = {
  id: WorkspaceModuleId;
  label: string;
  homeHref: string | null;
  getItems: (context: WorkspaceBuildContext) => NavItem[];
  /**
   * The section's semantic groups, when it declares any. Carried through here
   * because the sidebar assembles its own sections from module items and would
   * otherwise drop the grouping the navigation model defines.
   */
  getGroups?: (context: WorkspaceBuildContext) => NavGroup[] | undefined;
};

type WorkspaceProfileSectionSpec = {
  id: string;
  title: string;
  /**
   * Bands within the section, when it is long enough to need them.
   *
   * Declared here rather than on the module's nav section because the grouping
   * is a property of *this arrangement* — Range & Stock draws from two modules
   * and neither of them knows about the other. A group with nothing in it after
   * gating is dropped, the same way `buildModuleSection` drops one.
   */
  groups?: NavGroup[];
  /** The groups are bands inside the section's own panel (Reports' Insights), as `NavSection.panelGroups`. */
  panelGroups?: boolean;
  refs: Array<{
    moduleId: WorkspaceModuleId;
    href: string;
    /** The band this destination sits in. Must name one of `groups`. */
    group?: string;
    /**
     * Retail grants this arrangement asks of a destination another module
     * owns (any of), on top of the item's own `requires`.
     */
    requires?: Array<[RetailResource, RetailAction]>;
  }>;
};

type WorkspaceProfileRecipe = {
  label: string;
  /**
   * Where the workspace opens. A function when the answer depends on who is
   * asking: one school is a fee ledger to the bursar and a roll to the
   * registrar, and neither of them opened it to read the head's dashboard.
   */
  preferredHomeHref: string | null | ((role: string | null | undefined) => string | null);
  nativeModules: WorkspaceModuleId[];
  sections: WorkspaceProfileSectionSpec[];
};

function retailHomeHref(role: string | null | undefined): string {
  const normalized = role?.trim().toUpperCase();
  if (normalized === "CASHIER") return "/retail/shifts";
  if (normalized === "STOCK_CLERK") return "/retail/stock";
  return "/retail";
}

function resolveRecipeHomeHref(
  recipe: WorkspaceProfileRecipe,
  role: string | null | undefined,
): string | null {
  return typeof recipe.preferredHomeHref === "function"
    ? recipe.preferredHomeHref(role)
    : recipe.preferredHomeHref;
}

const DEFAULT_WORKSPACE_PROFILE: WorkspaceProfile = "GENERAL";
const CANONICAL_MODULE_IDS: readonly WorkspaceModuleId[] = ["people", "payroll", "accounting", "management"];
/**
 * Modules that need their own feature key present before they surface, on top of
 * having visible items. Empty since the dropped verticals left; kept because the
 * mechanism is what any future strict module hangs off.
 */
const STRICT_WORKSPACE_MODULE_FEATURE_KEYS: Partial<Record<WorkspaceModuleId, string>> = {};
// Retired profiles (`SCRAP_METAL`, `AUTOS`) have no entry: their owning module
// is gone. Nothing normalises to them any more, so the lookups below fall
// through to `GENERAL` rather than to a module that does not exist.
const PROFILE_OWNER_MODULES: Partial<Record<Exclude<WorkspaceProfile, "GENERAL">, WorkspaceModuleId>> = {
  GOLD_MINE: "gold",
  SCHOOLS: "schools",
  RETAIL: "retail",
  // The only profile whose owning module is one every other profile treats as
  // foundational. For a bureau, HR is not a supporting module — it is the product.
  PAYROLL: "payroll",
};
/**
 * The modules a workspace is built around.
 *
 * Everything else the platform has — people, payroll, accounting, stores,
 * maintenance, reporting, management — is a function every business performs,
 * and belongs in whichever workspace you happen to be standing in. These four
 * are not functions, they are the business: a school, a shop, a sales desk, a
 * mine. Two of them in one rail is not a longer rail, it is two jobs.
 *
 * A tenant that runs more than one gets one workspace per module, switched
 * from the company mark. A tenant that runs one — which is nearly all of them
 * — gets exactly what it got before: `getWorkspaceOptions` returns a single
 * option and nothing below changes.
 */
const WORKSPACE_OWNER_MODULES: readonly WorkspaceModuleId[] = [
  "schools",
  "retail",
  "crm",
  "gold",
];

/**
 * The stored profile a workspace resolves to, where one exists.
 *
 * CRM is absent on purpose. Its profile would have to be a value in the Prisma
 * `WorkspaceProfile` enum, and a sales desk does not need one: scoped to the
 * crm module, `GENERAL` builds precisely the rail a CRM-only tenant already
 * has today.
 */
const WORKSPACE_OWNER_PROFILES: Partial<Record<WorkspaceModuleId, WorkspaceProfile>> = {
  schools: "SCHOOLS",
  retail: "RETAIL",
  gold: "GOLD_MINE",
};

/**
 * What a workspace is called.
 *
 * The product's own names, taken from the vertical bundles, so a split tenant
 * reads the same word above its rail that an unsplit one does. Fixed rather
 * than resolved: the bundle is inferred from the tenant's *whole* feature set
 * and therefore answers the same thing on either side of the switcher, which
 * is precisely the lie this avoids.
 */
const WORKSPACE_OWNER_LABELS: Partial<Record<WorkspaceModuleId, string>> = {
  schools: "School Operations",
  retail: "Retail",
  crm: "Sales & CRM",
  gold: "Gold Operations",
};

const WORKSPACE_OWNER_ICONS: Partial<Record<WorkspaceModuleId, LucideIcon>> = {
  schools: MedusaAcademicCapIcon,
  retail: MedusaBuildingStorefrontIcon,
  crm: Funnel,
  gold: Gem,
};

/**
 * The back office, when a tenant runs more than one business.
 *
 * People, payroll, the books, the reports, the stores: one of each, however
 * many verticals are running. Filing them under whichever vertical happens to
 * be open would be a lie — a group with a school and a shop keeps one payroll —
 * and repeating them in every workspace costs seven marks of the ten tier one
 * has. So they get a mark of their own, and only where there is a switcher to
 * put it in.
 */
const BUSINESS_WORKSPACE_ID = "business";

/** One entry in the company mark's switcher. */
export type WorkspaceOption = {
  /** The module the workspace is built around; null is the remainder. */
  moduleId: WorkspaceModuleId | null;
  id: string;
  label: string;
  icon: LucideIcon;
};

const WORKSPACE_PROFILE_ICONS: Partial<Record<WorkspaceProfile, LucideIcon>> = {
  GOLD_MINE: Gem,
  SCHOOLS: MedusaAcademicCapIcon,
  RETAIL: MedusaBuildingStorefrontIcon,
  PAYROLL: Payments,
  GENERAL: Dashboard,
};
const WORKSPACE_MODULE_ORDER: readonly WorkspaceModuleId[] = [
  "gold",
  "schools",
  "retail",
  "crm",
  "people",
  "payroll",
  "stores",
  "maintenance",
  "accounting",
  "management",
  "reporting",
];

const SUPPORT_ITEMS: NavItem[] = [
  { href: "/help", icon: FileText, label: "Quick Tips" },
];

function createSectionModule(args: {
  id: WorkspaceModuleId;
  label: string;
  sectionId: string;
  homeHref: string;
}): WorkspaceModuleDefinition {
  return {
    id: args.id,
    label: args.label,
    homeHref: args.homeHref,
    getItems(context) {
      return context.navSectionById.get(args.sectionId)?.items ?? [];
    },
    getGroups(context) {
      return context.navSectionById.get(args.sectionId)?.groups;
    },
  };
}

const WORKSPACE_MODULES: Record<WorkspaceModuleId, WorkspaceModuleDefinition> = {
  gold: createSectionModule({
    id: "gold",
    label: "Gold Operations",
    sectionId: "gold",
    homeHref: "/gold",
  }),
  schools: {
    id: "schools",
    label: "School Operations",
    homeHref: "/schools",
    /**
     * The campus nav section is already the definition — see `lib/navigation.ts`.
     * This adds the one thing feature gating cannot express: a destination is a
     * campus grant, so a persona without it is being offered a door that answers
     * 403. A warden has no business being shown the fee ledger, and the rail is
     * where they should learn that, not the page.
     *
     * A row's own grant wins over its group's, and a group's verb is asked as
     * declared rather than always `view` — which is what lets Fees ask for
     * `issue` while Health and welfare, sitting under Students, asks for
     * `schools.welfare`.
     */
    getItems(context) {
      const items = context.navSectionById.get("schools")?.items ?? [];
      const access = schoolAccess(context.role);
      // A role the persona model does not describe — a tenant's own clerk, an
      // administrator — is not being refused by these grants, it is simply not
      // spoken about by them. Reading that silence as "no" would empty the rail
      // rather than tailor it.
      if (!access.persona) return items;

      return items.filter((item) => {
        const grant = item.grant ?? (item.group ? schoolBandGrant(item.group) : null);
        return !grant || access.can(grant.resource, grant.action ?? "view");
      });
    },
    getGroups(context) {
      return context.navSectionById.get("schools")?.groups;
    },
  },
  // The retail nav section is the definition — `lib/retail/nav/`, where each
  // item's `requires` decides who sees it (`buildContext`).
  retail: createSectionModule({
    id: "retail",
    label: "Retail",
    sectionId: "retail",
    homeHref: "/retail",
  }),
  crm: {
    id: "crm",
    label: "CRM",
    homeHref: "/crm",
    getItems(context) {
      return context.navSectionById.get("crm")?.items ?? [];
    },
    getGroups(context) {
      return context.navSectionById.get("crm")?.groups;
    },
  },
  people: createSectionModule({
    id: "people",
    label: "People",
    sectionId: "people",
    homeHref: "/people",
  }),
  payroll: createSectionModule({
    id: "payroll",
    label: "Payroll",
    sectionId: "payroll",
    homeHref: "/payroll/runs",
  }),
  stores: createSectionModule({
    id: "stores",
    label: "Stores & Inventory",
    sectionId: "stores",
    homeHref: "/retail/stock",
  }),
  maintenance: createSectionModule({
    id: "maintenance",
    label: "Maintenance & Assets",
    sectionId: "maintenance",
    homeHref: "/maintenance",
  }),
  reporting: {
    id: "reporting",
    label: "Reports",
    homeHref: "/reports",
    /**
     * One entry, and only when there is something behind it. Which reports a
     * person can read is decided per report by the page it is about, so the
     * entry asks the catalogue rather than a feature of its own.
     */
    getItems(context) {
      // Each row in the workspaces it is drawn in: a school's Overview, a mine's insights.
      const raw = context.workspaceProfile?.trim().toUpperCase() ?? "";
      const profile = normalizeWorkspaceProfile(context.workspaceProfile);
      const items = (context.navSectionById.get("reporting")?.items ?? []).filter(
        (item) => !item.profiles || item.profiles.includes(raw) || item.profiles.includes(profile),
      );
      const readable = reportCatalog(
        REPORT_DEFINITIONS,
        { role: context.role ?? "", enabledFeatures: context.enabledFeatures },
        null,
      );
      return readable.length > 0 ? items : [];
    },
    // The Insights band; each insight row is behind its page's feature (route registry).
    getGroups(context) {
      return context.navSectionById.get("reporting")?.groups;
    },
  },
  accounting: {
    id: "accounting",
    label: "Books",
    homeHref: "/books",
    // The panel the boards draw (`lib/navigation.ts`), each page behind its own feature.
    getItems(context) {
      // Every free row is open on every plan; a paid row shows once with its
      // price and a lock, and opens what that plan adds (lib/books/tiers.ts,
      // design/books/NOTES.md §1). The server refuses on its own.
      return (context.navSectionById.get("accounting")?.items ?? [])
        .filter((item) => canViewAccountingHref(item.href, context.enabledFeatures))
        .map((item) => {
          const tier = booksTierForPath(item.href);
          return tier && tier !== "free" && !hasBooksTier(context.enabledFeatures, tier) ? { ...item, lock: BOOKS_TIER_PRICE[tier] } : item;
        });
    },
    // A level's links out (Settings › In Management) are filtered as its rows are.
    getGroups(context) {
      return context.navSectionById.get("accounting")?.groups?.map((group) =>
        group.links
          ? {
              ...group,
              links: {
                ...group.links,
                items: group.links.items.filter(
                  (item) =>
                    (!item.roles || hasRole(context.role, item.roles)) &&
                    isRouteAllowedForRole(context.role, item.href) &&
                    canViewAccountingHref(item.href, context.enabledFeatures),
                ),
              },
            }
          : group,
      );
    },
  },
  management: {
    id: "management",
    // What is left in the panel once Management's own pages are behind the gear.
    label: "Compliance",
    homeHref: "/management/master-data",
    getItems(context) {
      // Management's full-page surface (Branding, Master data, Users) is
      // reached from the rail's gear, never from a panel (spec/shell.md): a
      // panel row into it left the panel it was clicked in. What stays is
      // the page in the shell, Compliance.
      return getVisibleManagementModuleItems(context.enabledFeatures)
        .filter((item) => !isSettingsSurfacePath(item.href.split("?")[0] ?? item.href))
        .map((item) => ({
          href: item.href,
          label: item.label,
          icon: item.icon ?? FileText,
        }));
    },
  },
};

/**
 * The campus arrangement, read off the navigation model rather than restated.
 *
 * `lib/navigation.ts` already declares the bands a school works in and what
 * sits in each. A second hand-written list of the same destinations drifted
 * from it — sixteen live routes, the whole master-data set among them, were
 * simply absent from the sidebar — so there is only the one list now. One band
 * is one section, and a band that gains a screen gains it in the rail the same
 * day.
 */
function buildSchoolsProfileSections(): WorkspaceProfileSectionSpec[] {
  const section = declaredSection("schools");
  if (!section) return [];

  // An overview is a destination, not a category, so an ungrouped item stays a
  // section of its own and renders as a plain link.
  const loose = section.items
    .filter((item) => !item.group)
    .map((item) => ({
      id: `schools-${item.label.toLowerCase().replace(/\s+/g, "-")}`,
      title: item.label,
      refs: [{ moduleId: "schools" as const, href: item.href }],
    }));

  const bands = (section.groups ?? []).map((group) => ({
    id: `schools-${group.id}`,
    title: group.label,
    refs: section.items
      .filter((item) => item.group === group.id)
      .map((item) => ({ moduleId: "schools" as const, href: item.href })),
  }));

  // Every report the workspace can open, beside the school's own. Pulled in by
  // the arrangement so a school that is one workspace of several still has it:
  // a split vertical's rail holds only what its arrangement asks for.
  const reports = {
    id: "schools-all-reports",
    title: "Reports",
    groups: REPORTS_NAV_GROUPS,
    panelGroups: true,
    refs: REPORTS_NAV_HREFS.map((href) => ({ moduleId: "reporting" as const, href })),
  };

  return [...loose, ...bands, reports];
}

/**
 * Where each campus persona lands.
 *
 * Everybody used to arrive on the head's overview, which is a screen about
 * somebody else's morning to the four people who are not the head. A bursar
 * opens a school to work the fee ledger and a registrar to work the roll.
 * Anyone the list does not name keeps the overview, which is the right answer
 * for the head and a safe one for everybody else.
 */
const SCHOOL_PERSONA_HOME_HREFS: Partial<Record<PersonaCode, string>> = {
  BURSAR: "/schools/finance",
  REGISTRAR: "/schools/students",
  HOD: "/schools/results/moderation",
  WARDEN: "/schools/boarding",
};

function schoolHomeHref(role: string | null | undefined): string {
  const persona = schoolAccess(role).persona;
  return (persona ? SCHOOL_PERSONA_HOME_HREFS[persona] : null) ?? "/schools";
}

// Retired profiles have no recipe. `normalizeWorkspaceProfile` maps them to
// `GENERAL`, and every lookup here falls back to the `GENERAL` recipe, so a
// stored `SCRAP_METAL` or `AUTOS` tenant gets the general workspace rather than
// an empty sidebar.
const WORKSPACE_PROFILE_RECIPES: Partial<Record<WorkspaceProfile, WorkspaceProfileRecipe>> & {
  GENERAL: WorkspaceProfileRecipe;
} = {
  GOLD_MINE: {
    label: "Gold Operations",
    preferredHomeHref: "/gold",
    nativeModules: ["gold", "reporting"],
    sections: [
      {
        id: "gold-operations",
        title: "Production",
        refs: [
          { moduleId: "gold", href: "/gold" },
          { moduleId: "gold", href: "/gold/intake/pours" },
          { moduleId: "gold", href: "/gold/intake/purchases" },
          { moduleId: "gold", href: "/gold/allocations" },
        ],
      },
      {
        id: "gold-chain",
        title: "Movement & Settlement",
        refs: [
          { moduleId: "gold", href: "/gold/transit/dispatches" },
          { moduleId: "gold", href: "/gold/settlement/receipts" },
          { moduleId: "gold", href: "/gold/settlement/approvals" },
        ],
      },
      {
        // Reports' panel, as every vertical draws it (PageMineReports).
        id: "gold-control",
        title: "Reports",
        groups: REPORTS_NAV_GROUPS,
        panelGroups: true,
        refs: REPORTS_NAV_HREFS.map((href) => ({ moduleId: "reporting" as const, href })),
      },
    ],
  },
  SCHOOLS: {
    label: "School Operations",
    preferredHomeHref: schoolHomeHref,
    nativeModules: ["schools"],
    sections: buildSchoolsProfileSections(),
  },
  RETAIL: {
    label: "Retail",
    // Where each role starts its day (00-foundations 5.3.4): the counter for a
    // cashier, the shelves for a stock clerk, the overview for everyone else.
    preferredHomeHref: retailHomeHref,
    /**
     * `stores` is native here, which is what removes "Stores & Inventory" as its
     * own entry from a retail sidebar: `buildAdditionalSections` only emits
     * modules the profile does *not* claim, so a native module contributes its
     * destinations to the curated sections and never renders a rail of its own.
     * Every other profile leaves `stores` unclaimed and still gets the section.
     */
    nativeModules: ["retail", "reporting", "stores"],
    /**
     * The retail modules, one rail mark each, in the canvas's order
     * (00-foundations 5.3.4), read from `lib/retail/nav/`, Setup last. The
     * gear at the foot of the rail is the Management surface, not a module.
     */
    sections: RETAIL_NAV_MODULES.map((module) => ({
      id: module.id,
      title: module.title,
      ...(module.groups ? { groups: module.groups, panelGroups: true } : {}),
      refs: module.items.map((item) => ({ moduleId: "retail" as const, href: item.href })),
    })),
  },
  PAYROLL: {
    label: "Payroll",
    // Somewhere real to land. A bureau sent to the general dashboard sees eight
    // tiles for modules it does not have — and it lands on the runs screen, not
    // the directory, because paying people is what it opened this for.
    preferredHomeHref: "/payroll/runs",
    nativeModules: ["people", "payroll", "accounting", "management"],
    sections: [
      {
        id: "payroll-month-end",
        title: "Month end",
        refs: [
          { moduleId: "payroll", href: "/payroll/runs" },
          { moduleId: "payroll", href: "/payroll/disbursements" },
        ],
      },
      {
        id: "payroll-statutory",
        title: "Statutory",
        refs: [
          { moduleId: "payroll", href: "/payroll/statutory" },
          { moduleId: "payroll", href: "/payroll/statutory/returns" },
        ],
      },
      // Not "People", and it does not claim `/people`. A curated section takes
      // its hrefs out of the module rails (`getPrimarySections` excludes
      // `usedHrefs`), so titling this "People" put two sections called People in
      // the rail *and* emptied the directory out of the one that owns it.
      // Compensation is what a bureau needs shortcut here; the People rail keeps
      // the people.
      {
        id: "payroll-compensation",
        title: "Compensation",
        refs: [
          { moduleId: "payroll", href: "/payroll/compensation" },
          { moduleId: "payroll", href: "/payroll/salaries" },
          { moduleId: "payroll", href: "/payroll/salaries/outstanding" },
        ],
      },
    ],
  },
  GENERAL: {
    label: "General Business",
    preferredHomeHref: null,
    nativeModules: [...WORKSPACE_MODULE_ORDER],
    sections: [],
  },
};

export function normalizeWorkspaceProfile(value: string | null | undefined): WorkspaceProfile {
  return normalizeWorkspaceProfileInput(value) ?? DEFAULT_WORKSPACE_PROFILE;
}

/**
 * The recipe for a profile, falling back to the general one. Only a retired
 * profile misses, and the general workspace is where a retired tenant belongs.
 */
function getWorkspaceProfileRecipe(profile: WorkspaceProfile): WorkspaceProfileRecipe {
  return WORKSPACE_PROFILE_RECIPES[profile] ?? WORKSPACE_PROFILE_RECIPES.GENERAL;
}

export function getWorkspaceProfileForTemplate(code: string | null | undefined): WorkspaceProfile | null {
  const normalized = String(code || "").trim().toUpperCase();
  if (!normalized) {
    return null;
  }

  if (normalized.includes("GOLD")) return "GOLD_MINE";
  if (normalized.includes("SCHOOL")) return "SCHOOLS";
  // Retired templates. A stored tenant still on one of these codes gets the
  // general workspace rather than a null profile, which would send it down the
  // "no template" path and lose the mapping altogether.
  if (
    normalized.includes("SCRAP") ||
    normalized.includes("AUTO") ||
    normalized.includes("CAR_SALES") ||
    normalized.includes("CAR-SALES") ||
    normalized.includes("SECURITY_STOCK")
  ) {
    return "GENERAL";
  }
  if (normalized.includes("THRIFT") || normalized.includes("RETAIL")) return "RETAIL";
  if (normalized.includes("PAYROLL") || normalized.includes("BUREAU")) return "PAYROLL";
  if (normalized.includes("CORE") || normalized.includes("ALL_FEATURES")) return "GENERAL";
  return null;
}

function buildContext(args: WorkspaceModelArgs): WorkspaceBuildContext {
  // Route-restricted roles (e.g. SALES_REP → CRM only) should never be shown
  // nav for areas the access layer will block anyway.
  const visibleNavSections = filterNavSectionsByEnabledFeatures(
    getNavSectionsForRole(args.role),
    args.enabledFeatures,
  )
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          isRouteAllowedForRole(args.role, item.href) &&
          (!item.requires || roleMeetsRetailRequires(args.role, item.requires)),
      ),
    }))
    .filter((section) => section.items.length > 0);

  return {
    ...args,
    visibleNavSections,
    navSectionById: new Map(visibleNavSections.map((section) => [section.id, section] as const)),
  };
}

function getVisibleModules(context: WorkspaceBuildContext): Map<WorkspaceModuleId, NavItem[]> {
  const normalizedEnabled = new Set((context.enabledFeatures ?? []).map((feature) => normalizeFeatureKey(feature)));
  const entries = WORKSPACE_MODULE_ORDER.map((moduleId) => {
    const moduleDefinition = WORKSPACE_MODULES[moduleId];
    return [moduleId, moduleDefinition.getItems(context)] as const;
  }).filter((entry) => {
    if (entry[1].length === 0) return false;
    if (entry[0] === "retail") {
      return Array.from(normalizedEnabled).some(
        (feature) => feature.startsWith("retail.") || feature === "portal.pos",
      );
    }
    const strictFeatureKey = STRICT_WORKSPACE_MODULE_FEATURE_KEYS[entry[0]];
    if (!strictFeatureKey) return true;
    return normalizedEnabled.has(normalizeFeatureKey(strictFeatureKey));
  });

  return new Map(entries);
}

function getVisibleItem(
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  moduleId: WorkspaceModuleId,
  href: string,
): NavItem | null {
  const item = visibleModules.get(moduleId)?.find((candidate) => candidate.href === href);
  return item ?? null;
}

function buildProfileSections(
  recipe: WorkspaceProfileRecipe,
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  role: string | null | undefined,
): WorkspaceNavSection[] {
  return recipe.sections
    .map((section) => {
      const items: NavItem[] = [];
      const seen = new Set<string>();

      for (const ref of section.refs) {
        const item = getVisibleItem(visibleModules, ref.moduleId, ref.href);
        if (!item || seen.has(item.href)) continue;
        if (ref.requires && !roleMeetsRetailRequires(role, ref.requires)) continue;
        seen.add(item.href);
        // The arrangement's grouping wins over whatever band the item carried
        // in its own module — `/stores/inventory` is "Stock" in both, but the
        // profile is the one that decided that here.
        items.push(ref.group ? { ...item, group: ref.group } : item);
      }

      // A group label with nothing under it is worse than no label.
      const present = new Set(items.map((item) => item.group).filter(Boolean));
      const groups = section.groups?.filter((group) => present.has(group.id));

      return {
        id: section.id,
        title: section.title,
        ...(groups && groups.length > 0 ? { groups } : {}),
        ...(section.panelGroups ? { panelGroups: true } : {}),
        items,
        workspaceGroup: "primary" as const,
      };
    })
    .filter((section) => section.items.length > 0);
}

function getOrderedModuleIds(verticalProduct: VerticalProductBundleDefinition): WorkspaceModuleId[] {
  const seen = new Set<WorkspaceModuleId>();
  const ordered: WorkspaceModuleId[] = [];

  for (const moduleId of [
    ...verticalProduct.primaryModules,
    ...verticalProduct.foundationalModules,
    ...WORKSPACE_MODULE_ORDER,
  ]) {
    if (seen.has(moduleId)) continue;
    seen.add(moduleId);
    ordered.push(moduleId);
  }

  return ordered;
}

function collectSectionHrefs(sections: WorkspaceNavSection[]): Set<string> {
  return new Set(sections.flatMap((section) => section.items.map((item) => item.href)));
}

/**
 * The groups a module's own nav section declares.
 *
 * The sidebar reassembles sections from module items, which loses everything on
 * the section but its items. Module ids and section ids line up for every
 * `createSectionModule` module, so reading the declaration back is enough.
 */
function declaredSection(moduleId: WorkspaceModuleId): NavSection | undefined {
  // Last match, not first, to stay consistent with `navSectionById` — the map
  // the module reads its items from is built from this array, so a later entry
  // with the same id wins there and this has to agree.
  let found: NavSection | undefined;
  for (const section of navSections) {
    if (section.id === moduleId) found = section;
  }
  return found;
}

function declaredGroups(moduleId: WorkspaceModuleId): NavGroup[] | undefined {
  return declaredSection(moduleId)?.groups;
}

function buildModuleSection(
  moduleId: WorkspaceModuleId,
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  workspaceGroup: WorkspaceSectionGroup,
  excludedHrefs?: Set<string>,
): WorkspaceNavSection | null {
  const items = (visibleModules.get(moduleId) ?? []).filter((item) => !excludedHrefs?.has(item.href));
  if (items.length === 0) return null;

  // Drop any group left with nothing in it after gating and exclusions.
  const present = new Set(items.map((item) => item.group).filter(Boolean));
  const groups = declaredGroups(moduleId)?.filter((group) => present.has(group.id));

  return {
    id: moduleId,
    title: WORKSPACE_MODULES[moduleId].label,
    ...(groups && groups.length > 0 ? { groups } : {}),
    // Carried through: the sidebar decides whether to render the groups as
    // root entries or as bands, and it can only do that if the flag survives
    // the trip through the module layer.
    ...(declaredSection(moduleId)?.flattenGroups ? { flattenGroups: true } : {}),
    ...(declaredSection(moduleId)?.ranked ? { ranked: true } : {}),
    ...(declaredSection(moduleId)?.panelGroups ? { panelGroups: true } : {}),
    items,
    workspaceGroup,
  };
}

function buildModuleSections(
  moduleId: WorkspaceModuleId,
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  workspaceGroup: WorkspaceSectionGroup,
  excludedHrefs?: Set<string>,
): WorkspaceNavSection[] {
  const section = buildModuleSection(moduleId, visibleModules, workspaceGroup, excludedHrefs);
  return section ? [section] : [];
}

function buildGeneralSections(
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  verticalProduct: VerticalProductBundleDefinition,
): WorkspaceNavSection[] {
  return getOrderedModuleIds(verticalProduct)
    .flatMap((moduleId) => buildModuleSections(moduleId, visibleModules, "primary"));
}

function buildCanonicalCoreSections(
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  excludedHrefs: Set<string>,
  verticalProduct: VerticalProductBundleDefinition,
  workspaceGroup: WorkspaceSectionGroup,
): WorkspaceNavSection[] {
  return getOrderedModuleIds(verticalProduct)
    .filter((moduleId): moduleId is WorkspaceModuleId => CANONICAL_MODULE_IDS.includes(moduleId))
    .flatMap((moduleId) => buildModuleSections(moduleId, visibleModules, workspaceGroup, excludedHrefs));
}

function buildAdditionalSections(
  recipe: WorkspaceProfileRecipe,
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  excludedHrefs: Set<string>,
  verticalProduct: VerticalProductBundleDefinition,
): WorkspaceNavSection[] {
  return getOrderedModuleIds(verticalProduct)
    .filter(
      (moduleId) =>
        !recipe.nativeModules.includes(moduleId) &&
        !CANONICAL_MODULE_IDS.includes(moduleId) &&
        visibleModules.has(moduleId),
    )
    .flatMap((moduleId) => buildModuleSections(moduleId, visibleModules, "additional", excludedHrefs));
}

/**
 * @param verticalOnly A workspace that is one of several stops at its own
 *   arrangement. The canonical core — people, payroll, the books, management —
 *   is shared work rather than this business's, and it has a mark of its own in
 *   the switcher; appending it here would put the same seven areas in every
 *   workspace and cost tier one most of its column. Whatever the arrangement
 *   itself pulls out of those modules stays, because that is a curated choice:
 *   Campus keeps Staff and families, Fees keeps the fee ledger.
 */
function getPrimarySections(
  recipe: WorkspaceProfileRecipe,
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  verticalProduct: VerticalProductBundleDefinition,
  role: string | null | undefined,
  verticalOnly = false,
): WorkspaceNavSection[] {
  if (recipe === WORKSPACE_PROFILE_RECIPES.GENERAL) {
    return buildGeneralSections(visibleModules, verticalProduct);
  }

  const profileSections = buildProfileSections(recipe, visibleModules, role);
  const usedHrefs = collectSectionHrefs(profileSections);

  if (verticalOnly || recipe === WORKSPACE_PROFILE_RECIPES.RETAIL) {
    return profileSections;
  }

  return [
    ...profileSections,
    ...buildCanonicalCoreSections(visibleModules, usedHrefs, verticalProduct, "primary"),
  ];
}

/**
 * The workspaces a tenant's modules earn it.
 *
 * Exported so the rail can draw the switcher without building every
 * workspace's sections to find out there is more than one.
 */
export function getWorkspaceOptions(args: WorkspaceModelArgs): WorkspaceOption[] {
  const context = buildContext(args);
  return workspaceOptionsFor(getVisibleModules(context), context);
}

function workspaceOptionsFor(
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  context: WorkspaceBuildContext,
): WorkspaceOption[] {
  /*
    Running the business, not borrowing a row from it.

    A module can be visible because something else lit one of its destinations
    up: a bottle store gets `crm.customers`, so the CRM module answers with
    retail's own customer ledger and nothing else. That is one row, not a
    second business, and offering the shopkeeper a switcher for it would be
    absurd. A module's own nav section surviving the feature gate is the
    difference, and it is the same gate everything else here reads.
  */
  const owned = WORKSPACE_OWNER_MODULES.filter(
    (moduleId) => visibleModules.has(moduleId) && context.navSectionById.has(moduleId),
  );
  if (owned.length === 0) {
    // Nothing vertical is running — a bureau, a books-only tenant. There is one
    // workspace and it is the whole platform, exactly as before.
    return [
      {
        moduleId: null,
        id: "GENERAL",
        label: WORKSPACE_PROFILE_RECIPES.GENERAL.label,
        icon: Dashboard,
      },
    ];
  }
  if (owned.length === 1) {
    // One business. The rail is the whole platform, as it always was, and there
    // is nothing to switch to — so no switcher and no back office to split off.
    const moduleId = owned[0]!;
    return [
      {
        moduleId,
        id: moduleId,
        label: WORKSPACE_OWNER_LABELS[moduleId] ?? WORKSPACE_MODULES[moduleId].label,
        icon: WORKSPACE_OWNER_ICONS[moduleId] ?? Dashboard,
      },
    ];
  }
  return [
    ...owned.map((moduleId) => ({
      moduleId,
      id: moduleId,
      label: WORKSPACE_OWNER_LABELS[moduleId] ?? WORKSPACE_MODULES[moduleId].label,
      icon: WORKSPACE_OWNER_ICONS[moduleId] ?? Dashboard,
    })),
    {
      moduleId: null,
      id: BUSINESS_WORKSPACE_ID,
      label: "Business",
      icon: Buildings,
    },
  ];
}

/**
 * Which workspace to open on.
 *
 * The stored choice if it still exists — a module can be switched off between
 * two sign-ins — then whichever one the tenant's own profile names, then the
 * first. Never nothing: `workspaceOptionsFor` always returns at least one.
 */
function pickWorkspace(
  options: WorkspaceOption[],
  activeWorkspaceId: string | null | undefined,
  tenantProfile: WorkspaceProfile,
): WorkspaceOption {
  const chosen = activeWorkspaceId
    ? options.find((option) => option.id === activeWorkspaceId)
    : undefined;
  if (chosen) return chosen;
  const byProfile = options.find(
    (option) => option.moduleId && WORKSPACE_OWNER_PROFILES[option.moduleId] === tenantProfile,
  );
  if (byProfile) return byProfile;
  // The tenant's profile names no vertical it is running — a bureau that has
  // since bought a shop, or a company that has never said what it is. Opening
  // it inside somebody else's business would be a guess; the back office is
  // the one workspace that is certainly theirs.
  return options.find((option) => option.id === BUSINESS_WORKSPACE_ID) ?? options[0]!;
}

/**
 * One workspace's share of the modules.
 *
 * A vertical keeps the other verticals out but not the shared modules, because
 * its own arrangement reaches into them — Campus draws Staff and families out
 * of `people`, and scoping that away would empty an area the design put there.
 * What it does not get is the *leftovers* of those modules: see the
 * `verticalOnly` note on `getPrimarySections`.
 */
function scopeModulesToWorkspace(
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  active: WorkspaceOption,
  recipe: WorkspaceProfileRecipe,
): Map<WorkspaceModuleId, NavItem[]> {
  const scoped = new Map(visibleModules);
  if (active.moduleId === null) {
    // The back office. Every vertical goes; what is left is the shared work.
    for (const moduleId of WORKSPACE_OWNER_MODULES) scoped.delete(moduleId);
    return scoped;
  }
  if (recipe === WORKSPACE_PROFILE_RECIPES.GENERAL) {
    // A vertical with no recipe of its own — CRM, whose profile is not a value
    // the stored enum carries. There is no curated arrangement to pull shared
    // destinations through, so the general builder would simply list every
    // module it can see. This workspace is its own module and nothing else.
    // Its reports come with it: every workspace can open the reports it is
    // about, and a sales desk's are its pipeline's.
    const items = visibleModules.get(active.moduleId);
    const scopedModules = new Map<WorkspaceModuleId, NavItem[]>(items ? [[active.moduleId, items]] : []);
    const reports = visibleModules.get("reporting");
    if (items && reports) scopedModules.set("reporting", reports);
    const stores = visibleModules.get("stores");
    if (stores) scopedModules.set("stores", stores);
    return scopedModules;
  }
  for (const moduleId of WORKSPACE_OWNER_MODULES) {
    if (moduleId !== active.moduleId) scoped.delete(moduleId);
  }
  return scoped;
}

function resolveEffectiveWorkspaceProfile(
  enabledFeatures: string[] | undefined,
  requestedProfile: WorkspaceProfile,
  visibleModules: Map<WorkspaceModuleId, NavItem[]>,
  /**
   * Did the tenant actually say GENERAL, or does it just not have a profile?
   *
   * `normalizeWorkspaceProfile` answers GENERAL to both — to `null`, because
   * that is the documented default, and to the string "GENERAL", because that
   * is what it means. Collapsing them cost the CRM tenant its identity: a
   * service business that says it is general was overruled by inference and
   * came back as a school, sidebar and all, while its own data (companies
   * numbered CRMC-, every owner Tafadzwa Mukono) rendered correctly
   * underneath.
   *
   * "I have no profile" is a question. "I am a general business" is an answer.
   * Only the first one gets inferred at.
   */
  profileWasStated: boolean,
): WorkspaceProfile {
  if (requestedProfile === "GENERAL") {
    if (profileWasStated) return "GENERAL";
    return inferWorkspaceProfileFromEnabledFeatures(enabledFeatures) ?? requestedProfile;
  }

  // A retired profile has no owner module, so every lookup below misses and the
  // tenant ends up on `GENERAL` — the documented landing place for one.
  const ownerModule = PROFILE_OWNER_MODULES[requestedProfile];
  if (ownerModule && visibleModules.has(ownerModule)) {
    return requestedProfile;
  }

  const inferredProfile = inferWorkspaceProfileFromEnabledFeatures(enabledFeatures);
  if (inferredProfile && inferredProfile !== "GENERAL") {
    const inferredOwnerModule = PROFILE_OWNER_MODULES[inferredProfile];
    if (inferredOwnerModule && visibleModules.has(inferredOwnerModule)) {
      return inferredProfile;
    }
  }

  for (const profile of WORKSPACE_PROFILES) {
    if (profile === "GENERAL") continue;
    const candidateModule = PROFILE_OWNER_MODULES[profile];
    if (candidateModule && visibleModules.has(candidateModule)) {
      return profile;
    }
  }

  return "GENERAL";
}

function getSupportItems(context: WorkspaceBuildContext): NavItem[] {
  const overviewSection = context.navSectionById.get("overview");
  return overviewSection?.items.filter((item) => item.href !== "/") ?? SUPPORT_ITEMS;
}

function getQuickActions(
  args: {
    role: string | null | undefined;
    enabledFeatures: string[] | undefined;
    workspaceProfile: WorkspaceProfile;
  },
): NavItem[] {
  return getPrimaryQuickActions({
    workspaceProfile: args.workspaceProfile,
    role: args.role,
    enabledFeatures: args.enabledFeatures,
  }).filter((item) => isRouteAllowedForRole(args.role, item.href));
}

function getGeneralDashboardItem(context: WorkspaceBuildContext): NavItem | null {
  const settingsSection = context.navSectionById.get("settings");
  return settingsSection?.items.find((item) => item.href === "/dashboard") ?? null;
}

function flattenVisibleItems(sections: WorkspaceNavSection[]): NavItem[] {
  return sections.flatMap((section) => section.items);
}

function getHomeTarget(args: {
  recipe: WorkspaceProfileRecipe;
  context: WorkspaceBuildContext;
  sections: WorkspaceNavSection[];
  workspaceProfile: WorkspaceProfile;
}): { href: string; label: string } {
  const verticalProduct = resolveWorkspaceVerticalProductBundle({
    enabledFeatures: args.context.enabledFeatures,
    workspaceProfile: args.workspaceProfile,
  });
  const visibleItems = flattenVisibleItems(args.sections);
  // The recipe answers first: it is the only one of the two that can see who is
  // signed in, and the bundle's href is the product's front door rather than
  // this person's. Where a recipe names a fixed path the two agree anyway.
  const preferredHomeHref =
    resolveRecipeHomeHref(args.recipe, args.context.role) ?? verticalProduct.preferredHomeHref;
  const preferredItem = preferredHomeHref
    ? visibleItems.find((item) => item.href === preferredHomeHref) ?? null
    : null;
  const generalDashboardItem =
    args.recipe === WORKSPACE_PROFILE_RECIPES.GENERAL
      ? getGeneralDashboardItem(args.context)
      : null;
  const fallbackItem = preferredItem ?? generalDashboardItem ?? visibleItems[0] ?? getSupportItems(args.context)[0] ?? SUPPORT_ITEMS[0];

  return {
    href: fallbackItem.href,
    label: fallbackItem.label,
  };
}

export function getWorkspaceHomeHref(profile: string | null | undefined): string {
  // No role to read here, so a per-persona recipe answers with its default.
  return resolveRecipeHomeHref(getWorkspaceProfileRecipe(normalizeWorkspaceProfile(profile)), null)
    ?? resolveWorkspaceVerticalProductBundle({
      enabledFeatures: undefined,
      workspaceProfile: profile,
    }).preferredHomeHref
    ?? "/dashboard";
}

export function getComputedWorkspaceHomeHref(args: WorkspaceModelArgs): string {
  return getWorkspaceSidebarModel(args).homeHref;
}

/** Whether a Build row's kind or module is one the workspace is provisioned for. */
function buildRowShown(when: BuildNavItem["when"], provisions: BuildProvisions): boolean {
  switch (when) {
    case undefined:
      return true;
    case "forms":
      return provisions.visitForms || provisions.enquiryForms || provisions.blocks;
    case "documents":
      return provisions.blocks || provisions.layouts;
    case "emails":
      return provisions.blocks;
    default:
      return provisions[when];
  }
}

/**
 * Build, in every workspace (spec/routes.md §5): its own module, never inside
 * the CRM's settings or Reports. It follows the workspace's Reports, as the
 * boards' rail does, or ends the rail where there is none.
 */
function withBuild(sections: WorkspaceNavSection[], context: WorkspaceBuildContext): WorkspaceNavSection[] {
  const declared = context.navSectionById.get("build");
  if (!declared || sections.some((section) => section.id === "build")) return sections;
  const reports = reportsSectionIndex(sections);
  // Somebody who builds: whoever reads the workspace's reports, or manages it.
  // A till's cashier has neither, and no Build.
  if (reports < 0 && !hasRole(context.role, ["SUPERADMIN", "MANAGER"])) return sections;
  const provisions = buildProvisions(context.enabledFeatures);
  const items = (declared.items as BuildNavItem[])
    .filter((item) => buildRowShown(item.when, provisions))
    .map((item): NavItem => {
      const row: BuildNavItem = { ...item };
      delete row.when;
      return row;
    });
  if (items.length === 0) return sections;
  const present = new Set(items.map((item) => item.group).filter(Boolean));
  const build: WorkspaceNavSection = {
    id: "build",
    title: declared.title,
    groups: declared.groups?.filter((group) => present.has(group.id)),
    panelGroups: true,
    items,
    workspaceGroup: "primary",
  };
  return reports >= 0 ? [...sections.slice(0, reports + 1), build, ...sections.slice(reports + 1)] : [...sections, build];
}

/** The section that holds the workspace's Reports (`/reports`, or the shop's `/retail/reports`). */
function reportsSectionIndex(sections: WorkspaceNavSection[]): number {
  return sections.findIndex((section) =>
    section.items.some((item) => (item.href.split("?")[0] ?? item.href) === "/reports" || item.href.startsWith("/retail/reports")),
  );
}

/** The rows of a module of its own that this role may open. */
function rowsForRole(items: NavItem[], role: string | null | undefined): NavItem[] {
  return items.filter((item) => (!item.roles || hasRole(role, item.roles)) && isRouteAllowedForRole(role, item.href));
}

/**
 * Explore and Vane, modules of their own (the boards' rail: … Reports,
 * Explore, Documents … and Vane). Explore follows the workspace's Reports,
 * for the owners and managers who may use it, where the workspace has Reports;
 * Vane's pages close the modules in every workspace that has any.
 */
function withExploreAndVane(sections: WorkspaceNavSection[], role: string | null | undefined): WorkspaceNavSection[] {
  if (sections.length === 0) return sections;
  let next = sections;
  const reports = reportsSectionIndex(next);
  const explore = rowsForRole(EXPLORE_NAV_ITEMS, role);
  if (reports >= 0 && explore.length > 0 && !next.some((section) => section.id === "explore")) {
    const section: WorkspaceNavSection = { id: "explore", title: "Explore", items: explore, workspaceGroup: "primary" };
    next = [...next.slice(0, reports + 1), section, ...next.slice(reports + 1)];
  }
  const vane = rowsForRole(VANE_NAV_ITEMS, role);
  if (vane.length > 0 && !next.some((section) => section.id === "vane")) {
    next = [...next, { id: "vane", title: "Vane", items: vane, workspaceGroup: "primary" }];
  }
  return next;
}

export function getWorkspaceSidebarModel(args: WorkspaceModelArgs): WorkspaceSidebarModel {
  const requestedProfile = normalizeWorkspaceProfile(args.workspaceProfile);
  // `normalizeWorkspaceProfileInput` returns null for absent or unrecognised
  // input, which is the only way to tell "nothing set" from a deliberate
  // "GENERAL". See the parameter note on `resolveEffectiveWorkspaceProfile`.
  const profileWasStated = normalizeWorkspaceProfileInput(args.workspaceProfile) !== null;
  const context = buildContext(args);
  const allVisibleModules = getVisibleModules(context);
  const workspaces = workspaceOptionsFor(allVisibleModules, context);
  const tenantProfile = resolveEffectiveWorkspaceProfile(
    args.enabledFeatures,
    requestedProfile,
    allVisibleModules,
    profileWasStated,
  );
  /*
    One workspace is the ordinary case, and nothing about it moves: the rail is
    the tenant's whole platform, resolved exactly as it was before any of this.

    Two is the case this exists for. A tenant running a school *and* a shop used
    to get both in one column — nine campus areas and seventeen retail rows,
    most of them under the fold — because the arrangement had no way to say
    "these are two jobs". Now the active workspace decides what the rail holds
    and what it is called, and the company mark switches between them.
  */
  const isSplit = workspaces.length > 1;
  const activeWorkspace = pickWorkspace(workspaces, args.activeWorkspaceId, tenantProfile);
  /** A vertical of a split tenant; the back office is not one. */
  const verticalOnly = isSplit && activeWorkspace.moduleId !== null;
  // The back office keeps the tenant's own profile, so a bureau's Month end and
  // Statutory survive the split — they are shared work, and the arrangement
  // that curated them is still the right one for them.
  const profile = verticalOnly
    ? WORKSPACE_OWNER_PROFILES[activeWorkspace.moduleId!] ?? "GENERAL"
    : tenantProfile;
  const recipe = getWorkspaceProfileRecipe(profile);
  const visibleModules = isSplit
    ? scopeModulesToWorkspace(allVisibleModules, activeWorkspace, recipe)
    : allVisibleModules;
  const verticalProduct = resolveWorkspaceVerticalProductBundle({
    enabledFeatures: args.enabledFeatures,
    workspaceProfile: profile,
  });
  const primarySections = getPrimarySections(recipe, visibleModules, verticalProduct, args.role, verticalOnly);
  const usedPrimaryHrefs = collectSectionHrefs(primarySections);
  // The retail workspace is the canvas's: its own modules and the Management
  // gear, nothing appended (00-foundations 5.3.2). A vertical of a split
  // tenant and the general workspace carry no leftovers either.
  const additionalSections =
    verticalOnly ||
    recipe === WORKSPACE_PROFILE_RECIPES.GENERAL ||
    recipe === WORKSPACE_PROFILE_RECIPES.RETAIL
      ? []
      : buildAdditionalSections(recipe, visibleModules, usedPrimaryHrefs, verticalProduct);
  // Management's full-page surface is behind the rail's gear, never a panel's
  // row (spec/shell.md): a row into it left the panel it was clicked in.
  const sections = withExploreAndVane(withBuild(
    [...primarySections, ...additionalSections]
      .map((section) => {
        const items = section.items.filter((item) => !isSettingsSurfacePath(item.href.split("?")[0] ?? item.href));
        if (items.length === section.items.length) return section;
        const present = new Set(items.map((item) => item.group).filter(Boolean));
        return { ...section, items, ...(section.groups ? { groups: section.groups.filter((group) => present.has(group.id)) } : {}) };
      })
      .filter((section) => section.items.length > 0),
    context,
  ), args.role);
  const homeTarget = getHomeTarget({
    recipe,
    context,
    sections,
    workspaceProfile: profile,
  });

  const eligibleIndustries = deriveEligibleIndustries({
    enabledFeatures: args.enabledFeatures,
    workspaceProfile: args.workspaceProfile,
    canOpen: (href) => isRouteAllowedForRole(args.role, href),
  });

  return {
    homeHref: homeTarget.href,
    homeLabel: homeTarget.label,
    // A split tenant's rail is named for the workspace it is showing. The
    // bundle cannot do it: resolved from the tenant's whole feature set, it
    // answers the same thing on either side of the switcher — which is how the
    // back office ended up captioned "Sales & CRM". An unsplit tenant is the
    // whole platform and keeps the name it has always had.
    workspaceLabel: isSplit
      ? activeWorkspace.label
      : verticalProduct.workspaceLabel || recipe.label,
    workspaceIcon: WORKSPACE_PROFILE_ICONS[profile] ?? Dashboard,
    quickActions: getQuickActions({
      role: args.role,
      enabledFeatures: args.enabledFeatures,
      workspaceProfile: profile,
    }),
    sections,
    supportItems: getSupportItems(context),
    workspaces,
    activeWorkspaceId: activeWorkspace.id,
    primaryIndustryProduct: verticalProduct.id,
    eligibleIndustries,
    currentContext: args.context ?? undefined,
  };
}
