import { prisma } from "@/lib/prisma"
import { sendRequisitionForApproval } from "@/lib/books/core/requisitions"

export type FundingStatus = "NONE" | "REQUESTED" | "APPROVED" | "FUNDED" | "PARTIALLY_FUNDED" | "REJECTED"

export interface FundingSummary {
  status: FundingStatus
  requiredAmount: number
  fundedAmount: number
  currency: string
  requisitions: Array<{
    id: string
    requisitionNo: string | null
    status: string
    amount: number
    currency: string
    submittedAt: Date | null
    approvedAt: Date | null
    disbursedAt: Date | null
    payoutMethod: string | null
    payoutReference: string | null
  }>
  latestRequisition: {
    id: string
    requisitionNo: string | null
    status: string
    amount: number
    currency: string
    submittedAt: Date | null
    approvedAt: Date | null
    disbursedAt: Date | null
  } | null
}

export async function getPayrollRunFunding(companyId: string, runId: string): Promise<FundingSummary> {
  const run = await prisma.payrollRun.findUnique({
    where: { id: runId },
    select: { companyId: true, netTotal: true },
  })

  if (!run || run.companyId !== companyId) {
    throw new Error("Payroll run not found")
  }

  const requisitions = await prisma.crmRequisition.findMany({
    where: { companyId, payrollRunId: runId },
    select: {
      id: true,
      requisitionNo: true,
      status: true,
      amount: true,
      currency: true,
      submittedAt: true,
      approvedAt: true,
      disbursedAt: true,
      payoutMethod: true,
      payoutReference: true,
    },
    orderBy: { createdAt: "desc" },
  })

  const reqList = requisitions.map((r) => ({
    id: r.id,
    requisitionNo: r.requisitionNo,
    status: r.status,
    amount: Number(r.amount),
    currency: r.currency,
    submittedAt: r.submittedAt,
    approvedAt: r.approvedAt,
    disbursedAt: r.disbursedAt,
    payoutMethod: r.payoutMethod,
    payoutReference: r.payoutReference,
  }))

  const disbursed = reqList.filter((r) => r.status === "DISBURSED" || r.status === "ACQUITTED")
  const fundedAmount = disbursed.reduce((sum, r) => sum + r.amount, 0)
  const requiredAmount = Number(run.netTotal)
  const currency = reqList[0]?.currency ?? "USD"

  let status: FundingStatus = "NONE"
  if (reqList.length > 0) {
    if (fundedAmount >= requiredAmount && requiredAmount > 0) {
      status = "FUNDED"
    } else if (fundedAmount > 0) {
      status = "PARTIALLY_FUNDED"
    } else if (reqList.some((r) => r.status === "APPROVED")) {
      status = "APPROVED"
    } else if (reqList.every((r) => r.status === "REJECTED" || r.status === "CANCELLED")) {
      status = "REJECTED"
    } else {
      status = "REQUESTED"
    }
  }

  return {
    status,
    requiredAmount,
    fundedAmount,
    currency,
    requisitions: reqList,
    latestRequisition: reqList[0] ?? null,
  }
}

export async function requestPayrollRunFunding(params: {
  companyId: string
  runId: string
  actorId: string
  notes?: string
}) {
  const { companyId, runId, actorId, notes } = params

  const run = await prisma.payrollRun.findUnique({
    where: { id: runId },
    include: {
      period: { select: { periodKey: true } },
    },
  })

  if (!run || run.companyId !== companyId) {
    throw new Error("Payroll run not found")
  }

  if (run.status !== "APPROVED" && run.status !== "POSTED") {
    throw new Error("Only approved or posted payroll runs can request funding")
  }

  const netAmount = Number(run.netTotal)
  if (netAmount <= 0) {
    throw new Error("Payroll run has zero or negative net total")
  }

  const periodKey = run.period?.periodKey ?? `Period ${run.periodId}`
  const purpose = `Payroll funding: ${periodKey} - Run #${run.runNumber}`

  return prisma.$transaction(async (tx) => {
    // Check if there is already an active (non-rejected/non-cancelled) funding requisition
    const existing = await tx.crmRequisition.findFirst({
      where: {
        companyId,
        payrollRunId: runId,
        status: { in: ["DRAFT", "SUBMITTED", "APPROVED", "DISBURSED"] },
      },
      select: { id: true, requisitionNo: true, status: true },
    })

    if (existing) {
      throw new Error(
        `Funding already requested: Requisition ${existing.requisitionNo ?? existing.id} (${existing.status})`,
      )
    }

    const draft = await tx.crmRequisition.create({
      data: {
        companyId,
        payrollRunId: runId,
        category: "PAYROLL",
        purpose,
        notes: notes ?? null,
        amount: netAmount,
        currency: "USD",
        requestedById: actorId,
        status: "DRAFT",
      },
    })

    const sent = await sendRequisitionForApproval(tx, {
      companyId,
      id: draft.id,
      requisitionNo: null,
      amount: draft.amount,
      actorId,
      at: new Date(),
    })

    return tx.crmRequisition.update({
      where: { id: draft.id },
      data: {
        status: "SUBMITTED",
        submittedAt: new Date(),
        requisitionNo: sent.requisitionNo,
        approvalLimit: sent.approvalLimit,
        approverId: sent.approverId,
      },
      select: {
        id: true,
        requisitionNo: true,
        status: true,
        amount: true,
        currency: true,
        purpose: true,
        submittedAt: true,
      },
    })
  })
}
