import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { hrPermissionDenial } from "@/lib/hr/permissions";
import { prisma } from "@/lib/prisma";

function normCurrency(raw: string | null | undefined): "USD" | "ZWG" {
  const c = (raw ?? "USD").trim().toUpperCase();
  return c === "ZWG" || c === "ZIG" ? "ZWG" : "USD";
}

export async function GET(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;

    const denial = hrPermissionDenial(session, "hr.payroll", "view");
    if (denial) return errorResponse(denial, 403);

    const companyId = session.user.companyId;
    const now = new Date();
    const currentMonthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

    const [
      employees,
      openPeriods,
      recentRuns,
      pendingBatches,
    ] = await Promise.all([
      prisma.employee.findMany({
        where: { companyId, isActive: true },
        select: {
          id: true,
          name: true,
          bankAccountNumber: true,
          mobileMoneyNumber: true,
          nssaNumber: true,
          fixedSalary: { select: { monthlyAmount: true, currency: true, isActive: true } },
          compensationProfiles: {
            where: { status: "ACTIVE", workflowStatus: "APPROVED" },
            select: { baseAmount: true, currency: true },
          },
        },
      }),
      prisma.payrollPeriod.findMany({
        where: { companyId, status: { not: "CLOSED" } },
        orderBy: { startDate: "desc" },
        take: 12,
        select: { id: true, periodKey: true, cycle: true, status: true, startDate: true, endDate: true, dueDate: true },
      }),
      prisma.payrollRun.findMany({
        where: { companyId },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          runNumber: true,
          status: true,
          grossTotal: true,
          deductionsTotal: true,
          netTotal: true,
          createdAt: true,
          period: { select: { id: true, periodKey: true, startDate: true, endDate: true } },
          createdBy: { select: { name: true } },
          lineItems: { select: { currency: true, grossAmount: true, netAmount: true } },
          fundingRequisitions: { select: { id: true, status: true } },
          disbursementBatches: { select: { id: true, status: true } },
        },
      }),
      prisma.disbursementBatch.findMany({
        where: { companyId, status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] } },
        select: { id: true, code: true, status: true, totalAmount: true, itemCount: true },
      }),
    ]);

    // Projected monthly HR cost — strictly separate USD and ZWG buckets
    let projectedUsd = 0;
    let projectedZwg = 0;
    let missingSalaryCount = 0;
    let missingPayoutCount = 0;

    for (const emp of employees) {
      const profiles = emp.compensationProfiles;
      if (profiles.length > 0) {
        for (const p of profiles) {
          const amt = Number(p.baseAmount);
          if (normCurrency(p.currency) === "ZWG") projectedZwg += amt;
          else projectedUsd += amt;
        }
      } else if (emp.fixedSalary && emp.fixedSalary.isActive && Number(emp.fixedSalary.monthlyAmount) > 0) {
        const amt = Number(emp.fixedSalary.monthlyAmount);
        if (normCurrency(emp.fixedSalary.currency) === "ZWG") projectedZwg += amt;
        else projectedUsd += amt;
      } else {
        missingSalaryCount += 1;
      }

      if (!emp.bankAccountNumber && !emp.mobileMoneyNumber) {
        missingPayoutCount += 1;
      }
    }

    const runsAwaitingAction = recentRuns.filter(
      (r) => r.status === "DRAFT" || r.status === "SUBMITTED" || r.status === "REJECTED",
    );
    const runsNeedingFunding = recentRuns.filter(
      (r) => r.status === "APPROVED" && r.fundingRequisitions.length === 0,
    );

    const activePeriod =
      openPeriods.find((p) => p.periodKey === currentMonthKey) ?? openPeriods[0] ?? null;

    const runsFormatted = recentRuns.map((r) => {
      let usdNet = 0;
      let zwgNet = 0;
      for (const line of r.lineItems) {
        if (normCurrency(line.currency) === "ZWG") zwgNet += Number(line.netAmount);
        else usdNet += Number(line.netAmount);
      }
      if (r.lineItems.length === 0) usdNet = Number(r.netTotal);
      return {
        id: r.id,
        runNumber: r.runNumber,
        periodId: r.period.id,
        periodKey: r.period.periodKey,
        status: r.status,
        employeeCount: r.lineItems.length,
        usdNet: Math.round(usdNet * 100) / 100,
        zwgNet: Math.round(zwgNet * 100) / 100,
        preparedBy: r.createdBy?.name ?? "System",
        createdAt: r.createdAt.toISOString(),
        funded: r.fundingRequisitions.length > 0,
        paidBatches: r.disbursementBatches.filter((b) => b.status === "PAID").length,
      };
    });

    return successResponse({
      currentMonthKey,
      activePeriod,
      activeStaffCount: employees.length,
      projected: {
        usd: Math.round(projectedUsd * 100) / 100,
        zwg: Math.round(projectedZwg * 100) / 100,
      },
      needs: {
        missingSalaryCount,
        missingPayoutCount,
        runsAwaitingActionCount: runsAwaitingAction.length,
        runsNeedingFundingCount: runsNeedingFunding.length,
        runsNeedingFundingId: runsNeedingFunding[0]?.id ?? null,
        pendingBatchesCount: pendingBatches.length,
        pendingBatchesTotal: Math.round(pendingBatches.reduce((s, b) => s + Number(b.totalAmount), 0) * 100) / 100,
        openPeriodsCount: openPeriods.length,
      },
      recentRuns: runsFormatted,
    });
  } catch (error) {
    console.error("[API] GET /api/payroll/overview error:", error);
    return errorResponse("Failed to load payroll overview");
  }
}
