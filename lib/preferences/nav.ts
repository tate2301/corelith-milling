import type { UserRole } from "@/lib/roles";
import { hasTokenFeature } from "@/lib/platform/gating/token-check";

/**
 * The two groups this file has always had.
 *
 * The surface's rail no longer draws them: `Rail.dc.html` groups every
 * destination — these and the management ones — as People, Operations,
 * Compliance, Company, School and My account, and that regrouping lives in
 * `lib/settings/management-nav.ts` beside the entries it orders. It is
 * presentation, and it reads `canViewPreferenceItem` below rather than
 * restating any part of it, so the arrays and the predicates here stay exactly
 * as they are — `getVisiblePreferencesItems` still returns the ordered ids
 * `nav.test.ts` pins, and `requirePreferencesAccess` still gates every route.
 */
export type PreferencesGroup = "account" | "organization";

export type PreferencesNavItem = {
  id: string;
  group: PreferencesGroup;
  label: string;
  href: string;
  /**
   * No longer rendered anywhere — rule 1 deleted the descriptive helper text
   * the shell drew from it. Kept because removing the field is a type change
   * that ripples well past presentation.
   */
  description: string;
};

export type PreferencesAccessInput = {
  role?: string | null;
  enabledFeatures?: string[] | undefined;
  /** The company's workspace profile from the session ("RETAIL", stored as "THRIFT"). */
  workspaceProfile?: string | null;
};

/**
 * A shop manages its sites in Setup › Sites (10-setup SET-02; 98-decisions,
 * owner direction 8): the operations sites register here is a mining one.
 */
function isRetailWorkspace(profile: string | null | undefined): boolean {
  const normalized = String(profile ?? "").trim().toUpperCase();
  return normalized === "RETAIL" || normalized === "THRIFT";
}

export const ACCOUNT_PREFERENCES_ITEMS: PreferencesNavItem[] = [
  {
    id: "profile",
    group: "account",
    label: "Profile",
    href: "/preferences/profile",
    description: "Name, phone, email, and workspace role.",
  },
  {
    id: "notifications",
    group: "account",
    label: "Notifications",
    href: "/preferences/notifications",
    description: "Choose which account notifications reach you.",
  },
  {
    id: "appearance",
    group: "account",
    label: "Appearance",
    href: "/preferences/appearance",
    description: "Light, dark, or system theme preference.",
  },
];

export const ORGANIZATION_PREFERENCES_ITEMS: PreferencesNavItem[] = [
  {
    id: "organization",
    group: "organization",
    label: "Organization",
    href: "/preferences/organization",
    description: "Workspace identity and account context.",
  },
  {
    id: "users",
    group: "organization",
    label: "Users",
    href: "/preferences/organization/users",
    description: "Directory and user access controls.",
  },
  {
    id: "sites",
    group: "organization",
    label: "Sites",
    href: "/preferences/organization/sites",
    description: "Operational sites used across reporting.",
  },
  {
    id: "departments",
    group: "organization",
    label: "Departments",
    href: "/preferences/organization/departments",
    description: "HR departments used for assignment and payroll.",
  },
  {
    id: "branding",
    group: "organization",
    label: "Branding",
    href: "/preferences/organization/branding",
    description: "Company identity, assets, and defaults.",
  },
  {
    id: "templates",
    group: "organization",
    label: "Templates",
    href: "/preferences/organization/templates",
    description: "Document template library.",
  },
  {
    id: "reports",
    group: "organization",
    label: "Reports",
    href: "/management/reports",
    description: "Which reports are offered, and how each opens.",
  },
  {
    id: "billing",
    group: "organization",
    label: "Billing",
    // Billing moved to Plans and apps (phase 6): this is its canonical address.
    href: "/plans",
    description: "Plan, renewal, limits, and offline payment guidance.",
  },
  {
    id: "activity",
    group: "organization",
    label: "Activity",
    href: "/activity?view=workspace",
    description: "Who changed what across the workspace.",
  },
];

export function isOrgAdminRole(role: string | null | undefined): role is Extract<UserRole, "SUPERADMIN" | "MANAGER"> {
  return role === "SUPERADMIN" || role === "MANAGER";
}

export function canViewBilling(input: PreferencesAccessInput): boolean {
  return input.role === "SUPERADMIN" || input.role === "MANAGER" || input.role === "FINANCE_OFFICER";
}

export function canViewPreferenceItem(
  itemId: string,
  input: PreferencesAccessInput,
): boolean {
  const { role, enabledFeatures } = input;

  if (ACCOUNT_PREFERENCES_ITEMS.some((item) => item.id === itemId)) return true;

  if (itemId === "billing") return canViewBilling(input);
  if (itemId === "organization") return isOrgAdminRole(role);
  // The log covers every module, so it answers to the workspace's admins on
  // every plan — the same people `/api/activity` serves.
  if (itemId === "activity") return isOrgAdminRole(role);
  // Who hears about what across the workspace (Management → Notifications):
  // the same people, since it reads everyone's notifications.
  if (itemId === "notification-routing") return isOrgAdminRole(role);
  // Which reports are offered and how they open is a workspace decision, made
  // by the same people who decide who works here.
  if (itemId === "reports") return isOrgAdminRole(role);
  // Books' core settings in Management: the owner, a manager or the accountant (books-final §3.2).
  if (itemId === "money-and-tax" || itemId === "money-accounts" || itemId === "money-approvals" || itemId === "accountant-export") {
    return role === "SUPERADMIN" || role === "MANAGER" || role === "FINANCE_OFFICER";
  }
  if (itemId === "users") {
    return isOrgAdminRole(role) && hasTokenFeature(enabledFeatures, "admin.user-management.directory");
  }
  if (itemId === "sites") {
    if (isRetailWorkspace(input.workspaceProfile)) return false;
    return isOrgAdminRole(role) && hasTokenFeature(enabledFeatures, "admin.sites-sections");
  }
  if (itemId === "departments") {
    return isOrgAdminRole(role) && hasTokenFeature(enabledFeatures, "hr.employees");
  }
  // The Apps group (design/core-modules/spec/management.md): what the
  // workspace connects to, what it adds, and how Vane works for it. Decided by
  // the workspace's admins, as the organisation's own settings are.
  if (itemId === "integrations" || itemId === "marketplace" || itemId === "vane" || itemId === "explore") return isOrgAdminRole(role);
  if (itemId === "branding" || itemId === "templates") {
    return role === "SUPERADMIN" && hasTokenFeature(enabledFeatures, "core.branding.manage");
  }

  return false;
}

export function getVisiblePreferencesItems(input: PreferencesAccessInput): PreferencesNavItem[] {
  return [...ACCOUNT_PREFERENCES_ITEMS, ...ORGANIZATION_PREFERENCES_ITEMS].filter((item) =>
    canViewPreferenceItem(item.id, input),
  );
}

export function getDefaultPreferencesHref(input: PreferencesAccessInput): string {
  return getVisiblePreferencesItems(input)[0]?.href ?? "/preferences/profile";
}
