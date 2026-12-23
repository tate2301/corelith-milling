import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { isBillingAdmin } from "@/lib/platform/plans";
import { purchaseVertical } from "@/lib/platform/purchase";

/**
 * Buying a vertical (WK-checkout): settle the purchase by hand — cash or
 * cheque, the only way this platform takes a subscription — which records the
 * payment, puts the vertical on the bill and switches its template's features
 * on. A billing administrator alone (`billing_admin`): the same authority
 * that opens Plans and apps, because what this writes is money the workspace
 * owes. The figures themselves are worked out where they are drawn, from the
 * bill the billing route already answers.
 */
export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;
    if (!isBillingAdmin(session.user.role)) {
      return errorResponse("Insufficient permissions to change billing", 403);
    }

    const body = (await request.json().catch(() => null)) as { vertical?: string; method?: string } | null;
    const vertical = typeof body?.vertical === "string" ? body.vertical : null;
    const method = typeof body?.method === "string" ? body.method.trim() : "";
    if (!vertical) return errorResponse("A vertical is required", 400);
    if (!/^(cash|cheque)$/i.test(method)) return errorResponse("Pay by cash or cheque", 400);

    const result = await purchaseVertical({
      companyId: session.user.companyId,
      vertical,
      method: method[0]!.toUpperCase() + method.slice(1).toLowerCase(),
    });
    if (!result) return errorResponse("This vertical cannot be added", 409);

    return successResponse(result);
  } catch {
    return errorResponse("The purchase did not go through", 500);
  }
}