import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { prisma } from "@/lib/prisma";

/**
 * The Start flow's second step (SU-Start 2: "The business") — business name,
 * prices' currency, VAT registration and the tax numbers, written to the
 * workspace's accounting settings. A billing-owning org administrator alone:
 * the same authority the setup hub asks.
 */
export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;
    if (!isOrgAdminRole(session.user.role)) {
      return errorResponse("Insufficient permissions to change setup", 403);
    }

    const body = (await request.json().catch(() => null)) as {
      legalName?: unknown;
      baseCurrency?: unknown;
      vatRegistered?: unknown;
      vatNumber?: unknown;
      taxNumber?: unknown;
    } | null;
    const legalName = typeof body?.legalName === "string" ? body.legalName.trim() : "";
    if (!legalName) return errorResponse("A business name is required", 400);
    const baseCurrency =
      body?.baseCurrency === "ZWG" ? "ZWG" : body?.baseCurrency === "BOTH" ? "BOTH" : "USD";
    const vatRegistered = body?.vatRegistered === true;
    const vatNumber = typeof body?.vatNumber === "string" ? body.vatNumber.trim() : null;
    const taxNumber = typeof body?.taxNumber === "string" ? body.taxNumber.trim() : null;

    const companyId = session.user.companyId;
    const settings = await prisma.accountingSettings.upsert({
      where: { companyId },
      update: {
        legalName,
        baseCurrency,
        // A VAT number is only kept while the registration says it is one.
        vatNumber: vatRegistered ? vatNumber : null,
        taxNumber,
      },
      create: {
        companyId,
        legalName,
        baseCurrency,
        vatNumber: vatRegistered ? vatNumber : null,
        taxNumber,
      },
      select: { id: true, legalName: true, baseCurrency: true, vatNumber: true, taxNumber: true },
    });

    // The workspace's name follows the business's (the board's own header).
    await prisma.company.update({
      where: { id: companyId },
      data: { name: legalName },
    }).catch(() => {
      /* the company's own name is not the settings' to break */
    });

    return successResponse({ settings });
  } catch {
    return errorResponse("The business details did not save", 500);
  }
}