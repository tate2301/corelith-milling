import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { hrPermissionDenial } from "@/lib/hr/permissions";
import { deletePayrollPeriods } from "@/lib/payroll/delete-periods";
import { prisma } from "@/lib/prisma";
import { ensureApproverRole } from "@/lib/workflow/approvals";

const bodySchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200),
});

export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;

    const denial = hrPermissionDenial(session, "hr.payroll", "edit");
    if (denial) return errorResponse(denial, 403);
    if (!ensureApproverRole(session)) {
      return errorResponse("Insufficient permissions to delete payroll periods", 403);
    }

    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) {
      return errorResponse("Select at least one payroll period.", 400, parsed.error.issues);
    }

    const result = await deletePayrollPeriods(prisma, session.user.companyId, parsed.data.ids);
    if (result.deletedIds.length === 0 && result.skipped.length > 0) {
      return errorResponse(result.message, 409, { skipped: result.skipped });
    }

    return successResponse({
      deletedIds: result.deletedIds,
      deletedCount: result.deletedIds.length,
      skipped: result.skipped,
      message: result.message,
    });
  } catch (error) {
    console.error("[API] POST /api/payroll/periods/bulk-delete error:", error);
    return errorResponse("Failed to delete payroll periods");
  }
}
