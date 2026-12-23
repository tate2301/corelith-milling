import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { errorResponse, successResponse, validateSession } from "@/lib/api-utils"
import { hrPermissionDenial } from "@/lib/hr/permissions"
import { ensureApproverRole } from "@/lib/workflow/approvals"
import { getPayrollRunFunding, requestPayrollRunFunding } from "@/lib/payroll/funding"

const requestFundsSchema = z.object({
  notes: z.string().max(1000).optional(),
})

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const sessionResult = await validateSession(request)
    if (sessionResult instanceof NextResponse) return sessionResult
    const { session } = sessionResult
    const denial = hrPermissionDenial(session, "hr.payroll", "view")
    if (denial) return errorResponse(denial, 403)
    const { id } = await params

    const funding = await getPayrollRunFunding(session.user.companyId, id)
    return successResponse(funding)
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to fetch funding status"
    return errorResponse(msg, 400)
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const sessionResult = await validateSession(request)
    if (sessionResult instanceof NextResponse) return sessionResult
    const { session } = sessionResult
    const denial = hrPermissionDenial(session, "hr.payroll", "edit")
    if (denial) return errorResponse(denial, 403)

    if (!ensureApproverRole(session)) {
      return errorResponse("Insufficient permissions to request funding", 403)
    }

    const { id } = await params
    const body = await request.json().catch(() => ({}))
    const validated = requestFundsSchema.parse(body)

    const requisition = await requestPayrollRunFunding({
      companyId: session.user.companyId,
      runId: id,
      actorId: session.user.id,
      notes: validated.notes,
    })

    return successResponse({
      message: `Requisition ${requisition.requisitionNo ?? requisition.id} submitted to Finance.`,
      requisition,
    }, 201)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("Validation failed", 400, error.issues)
    }
    const msg = error instanceof Error ? error.message : "Failed to request funding"
    return errorResponse(msg, 400)
  }
}
