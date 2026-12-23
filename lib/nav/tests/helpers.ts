import { getClientTemplateFeatureKeys } from "@/lib/platform/client-templates";

/** The feature keys a client template grants. */
export function templateFeatures(code: string): string[] {
  return getClientTemplateFeatureKeys(code);
}

/** A cheaper name for the suite: the template's feature keys. */
export const getProductGroupsForTemplate = templateFeatures;

/** The registry's product groups a template's vertical owns. */
const OWNED_BY_TEMPLATE: Record<string, readonly string[]> = {
  TEMPLATE_GOLD_MINE: ["huchu"],
  TEMPLATE_SCHOOLS: ["campus"],
  TEMPLATE_RETAIL: ["tender"],
  TEMPLATE_CRM: ["crm"],
  TEMPLATE_TECH_WORKSHOP: ["assets"],
  TEMPLATE_PAYROLL_BUREAU: ["payroll"],
  TEMPLATE_CORE_STARTER: [],
  TEMPLATE_ALL_FEATURES: ["tender", "campus", "huchu", "crm", "assets"],
};

/** The product groups a template owns, by its vertical's bundle. */
export function templateOwns(code: string): readonly string[] {
  return OWNED_BY_TEMPLATE[code] ?? [];
}