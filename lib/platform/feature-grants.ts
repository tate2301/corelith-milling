import { canHrRoleDo, type HrAction, type HrResource } from "@/lib/hr/permissions";

/**
 * Grants written as a feature (`["maintenance.work-orders", "update"]` or
 * `["hr.payroll", "update"]`): held while the caller's workspace has that
 * feature switched on (and, for `hr.*`, while the caller's role holds the
 * action in `lib/hr/permissions.ts`). CRM and Stores keep their module-wide
 * rule (any of the module's features), as their lists always have.
 *
 * Plain data in, a boolean out, so the list API, the record frame, the lookup
 * API and the sheet host all answer a feature grant the same way. Null: not a
 * feature grant, someone else's to answer.
 */
const MODULE_WIDE = ["crm.", "stores."] as const;
const BY_KEY = ["maintenance."] as const;

const HR_ACTION_MAP: Record<string, HrAction> = {
  view: "view",
  create: "create",
  update: "edit",
  delete: "approve",
  submit: "submit",
  approve: "approve",
  disburse: "disburse",
  configure: "configure",
};

export function featureGrantHeld(
  grant: readonly [string, string],
  enabledFeatures: readonly string[] | null | undefined,
  role?: string | null,
): boolean | null {
  const [resource, action] = grant;
  const enabled = enabledFeatures ?? [];
  const wide = MODULE_WIDE.find((prefix) => resource.startsWith(prefix));
  if (wide) return enabled.some((feature) => feature.startsWith(wide));
  if (BY_KEY.some((prefix) => resource.startsWith(prefix))) return enabled.includes(resource);
  if (resource.startsWith("hr.")) {
    // Allow when the exact HR feature is enabled OR a sibling HR/Payroll feature is enabled for shared lookups.
    const featureOn = enabled.includes(resource) || enabled.includes("hr.core");
    if (!featureOn) return false;
    if (role !== undefined) {
      const mapped = HR_ACTION_MAP[action] ?? "view";
      return canHrRoleDo(role, resource as HrResource, mapped);
    }
    return true;
  }
  return null;
}
