import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { errorResponse, successResponse, validateSession } from "@/lib/api-utils"
import { hrPermissionDenial } from "@/lib/hr/permissions"
import { recordEvent } from "@/lib/books/core"
import { prisma } from "@/lib/prisma"
import { ensureApproverRole } from "@/lib/workflow/approvals"
const lineItemPatchSchema = z.object({
  id: z.string().uuid(),
  baseAmount: z.number().min(0).optional(),
  variableAmount: z.number().min(0).optional(),
  allowancesTotal: z.number().min(0).optional(),
  deductionsTotal: z.number().min(0).optional(),
  grossAmount: z.number().min(0).optional(),
  netAmount: z.number().min(0).optional(),
  notes: z.string().max(1000).optional(),
})

const runPatchSchema = z
  .object({
    notes: z.string().max(1000).optional(),
    lineItems: z.array(lineItemPatchSchema).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: "No fields provided" })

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

    const baseInclude = {
      period: {
        select: {
          id: true,
          periodKey: true,
          startDate: true,
          endDate: true,
          dueDate: true,
          status: true,
        },
      },
      createdBy: { select: { id: true, name: true } },
      submittedBy: { select: { id: true, name: true } },
      approvedBy: { select: { id: true, name: true } },
      lineItems: {
        include: {
          employee: {
            select: {
              id: true,
              employeeId: true,
              name: true,
              department: { select: { code: true, name: true } },
              grade: { select: { code: true, name: true } },
            },
          },
          compensationProfile: {
            select: {
              id: true,
              baseAmount: true,
              currency: true,
              effectiveFrom: true,
              effectiveTo: true,
            },
          },
          components: true,
        },
        orderBy: { employee: { name: "asc" as const } },
      },
      disbursementBatches: {
        select: {
          id: true,
          code: true,
          status: true,
          method: true,
          totalAmount: true,
          itemCount: true,
          cashCustodian: true,
          paidAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" as const },
      },
      adjustments: {
        select: {
          id: true,
          employeeId: true,
          targetType: true,
          amountDelta: true,
          reason: true,
          status: true,
          createdAt: true,
          employee: { select: { id: true, name: true, employeeId: true } },
        },
      },
    }

    const run = await prisma.payrollRun.findUnique({
      where: { id },
      include: baseInclude,
    })

    if (!run || run.companyId !== session.user.companyId) {
      return errorResponse("Payroll run not found", 404)
    }

    let fundingRequisitions: Array<{
      id: string
      requisitionNumber: string
      status: string
      totalAmount: unknown
      currency: string
      requestedAt: Date | null
      approvedAt: Date | null
      disbursedAt: Date | null
    }> = []

    try {
      const reqs = await prisma.crmRequisition.findMany({
        where: { companyId: session.user.companyId, payrollRunId: id },
        select: {
          id: true,
          requisitionNo: true,
          status: true,
          amount: true,
          currency: true,
          submittedAt: true,
          createdAt: true,
          approvedAt: true,
          disbursedAt: true,
        },
        orderBy: { createdAt: "desc" },
      })
      fundingRequisitions = reqs.map((r) => ({
        id: r.id,
        requisitionNumber: r.requisitionNo ?? "",
        status: r.status,
        totalAmount: r.amount,
        currency: r.currency,
        requestedAt: r.submittedAt ?? r.createdAt,
        approvedAt: r.approvedAt,
        disbursedAt: r.disbursedAt,
      }))
    } catch {
      // Gracefully degrade if a preview DB hasn't applied the payrollRunId migration yet.
      fundingRequisitions = []
    }

    return successResponse({ ...run, fundingRequisitions })
  } catch (error) {
    console.error("[API] GET /api/payroll/runs/[id] error:", error)
    return errorResponse("Failed to fetch payroll run")
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const sessionResult = await validateSession(request)
    if (sessionResult instanceof NextResponse) return sessionResult
    const { session } = sessionResult
    const denial = hrPermissionDenial(session, "hr.payroll", "edit")
    if (denial) return errorResponse(denial, 403)
    const { id } = await params
    const body = await request.json()
    const validated = runPatchSchema.parse(body)

    if (!ensureApproverRole(session)) {
      return errorResponse("Insufficient permissions to edit payroll runs", 403)
    }

    const existing = await prisma.payrollRun.findUnique({
      where: { id },
      select: { companyId: true, status: true },
    })
    if (!existing || existing.companyId !== session.user.companyId) {
      return errorResponse("Payroll run not found", 404)
    }
    if (existing.status !== "DRAFT") {
      return errorResponse("Only draft payroll runs can be edited", 400)
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (validated.lineItems && validated.lineItems.length > 0) {
        for (const line of validated.lineItems) {
          await tx.payrollLineItem.updateMany({
            where: { id: line.id, runId: id },
            data: {
              baseAmount: line.baseAmount,
              variableAmount: line.variableAmount,
              allowancesTotal: line.allowancesTotal,
              deductionsTotal: line.deductionsTotal,
              grossAmount: line.grossAmount,
              netAmount: line.netAmount,
              notes: line.notes,
            },
          })
        }
      }

      const lineTotals = await tx.payrollLineItem.aggregate({
        where: { runId: id },
        _sum: {
          grossAmount: true,
          allowancesTotal: true,
          deductionsTotal: true,
          netAmount: true,
        },
      })

      return tx.payrollRun.update({
        where: { id },
        data: {
          notes: validated.notes,
          grossTotal: lineTotals._sum.grossAmount ?? 0,
          allowancesTotal: lineTotals._sum.allowancesTotal ?? 0,
          deductionsTotal: lineTotals._sum.deductionsTotal ?? 0,
          netTotal: lineTotals._sum.netAmount ?? 0,
        },
        include: {
          period: {
            select: {
              id: true,
              periodKey: true,
              startDate: true,
              endDate: true,
              dueDate: true,
              status: true,
            },
          },
          lineItems: {
            include: {
              employee: { select: { id: true, employeeId: true, name: true } },
              components: true,
            },
            orderBy: { employee: { name: "asc" } },
          },
        },
      })
    })

    try {
      // A draft run moves no money (it posts through the core when approved): a record only.
      await recordEvent(prisma, {
        companyId: session.user.companyId,
        sourceDomain: "payroll",
        sourceAction: "run-updated",
        sourceId: updated.id,
        entryDate: updated.updatedAt,
        description: `Payroll run ${updated.runNumber} updated (draft)`,
        payload: {
          lineItems: validated.lineItems?.map((line) => line.id) ?? [],
        },
        createdById: session.user.id,
      })
    } catch (error) {
      console.error("[Accounting] Payroll run update capture failed:", error)
    }

    return successResponse(updated)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("Validation failed", 400, error.issues)
    }
    console.error("[API] PATCH /api/payroll/runs/[id] error:", error)
    return errorResponse("Failed to update payroll run")
  }
}
