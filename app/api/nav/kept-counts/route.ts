import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { FEATURE_CATALOG } from "@/lib/platform/feature-catalog";

/**
 * What an ended module still holds (ST-down): "Your 34 deals, 112 leads and
 * 9 jobs are kept" — the counts of the module's own records, read at read
 * time, never stored. The feature key names the module; its catalog entry
 * names the domain, and the domain names its records.
 */

/** One thing a domain keeps, counted: its label in the explainer's sentence. */
type KeptKind = { label: string; count: (companyId: string) => Promise<number> };

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** A domain's records, in the sentence's order. */
const KEPT_BY_DOMAIN: Record<string, KeptKind[]> = {
  crm: [
    { label: "deals", count: (companyId) => prisma.crmDeal.count({ where: { companyId } }) },
    { label: "leads", count: (companyId) => prisma.crmLead.count({ where: { companyId } }) },
    { label: "jobs", count: (companyId) => prisma.crmProject.count({ where: { companyId } }) },
  ],
  retail: [
    { label: "sales", count: (companyId) => prisma.retailSale.count({ where: { companyId } }) },
  ],
  schools: [
    { label: "students", count: (companyId) => prisma.schoolStudent.count({ where: { companyId } }) },
  ],
  gold: [
    { label: "pours", count: (companyId) => prisma.goldPour.count({ where: { companyId } }) },
  ],
  maintenance: [
    { label: "work orders", count: (companyId) => prisma.workOrder.count({ where: { companyId } }) },
  ],
};

const LIST = new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" });

/**
 * The kept records of the module a feature key names, in one sentence: "Your
 * 34 deals, 112 leads and 9 jobs are kept." Empty when the domain keeps
 * nothing countable — the sentence is not drawn without something in it.
 */
export async function GET(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;

    const key = new URL(request.url).searchParams.get("key");
    const entry = key ? FEATURE_CATALOG.find((feature) => feature.key === key) : null;
    const kinds = entry ? KEPT_BY_DOMAIN[entry.domain] : null;
    if (!entry || !kinds || kinds.length === 0) return successResponse({ sentence: null });

    const companyId = session.user.companyId;
    const counted = await Promise.all(kinds.map((kind) => kind.count(companyId)));
    const words = kinds.map((kind, index) => plural(counted[index]!, kind.label, kind.label));
    return successResponse({
      sentence: `Your ${LIST.format(words)} are kept`,
      counts: kinds.map((kind, index) => ({ label: kind.label, count: counted[index] })),
    });
  } catch {
    return errorResponse("Could not read what is kept", 500);
  }
}