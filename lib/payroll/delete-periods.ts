import type { PrismaClient } from "@prisma/client";

export type SkippedPeriod = {
  id: string;
  periodKey: string;
  reason: string;
};

export type DeletePeriodsResult = {
  deletedIds: string[];
  deletedKeys: string[];
  skipped: SkippedPeriod[];
  message: string;
};

const LOCKED_RUN_STATUSES = new Set(["SUBMITTED", "APPROVED", "POSTED"]);

/**
 * Safely deletes one or more payroll periods and cascades any draft/rejected
 * run children in strict FK order inside a single transaction.
 *
 * Periods that are CLOSED, have a SUBMITTED/APPROVED/POSTED run, or have any
 * PAID disbursement batch or PAID employee payment are never deleted and are
 * reported in `skipped` with a plain-English reason.
 */
export async function deletePayrollPeriods(
  prisma: PrismaClient,
  companyId: string,
  ids: readonly string[],
): Promise<DeletePeriodsResult> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { deletedIds: [], deletedKeys: [], skipped: [], message: "No periods selected." };
  }

  const periods = await prisma.payrollPeriod.findMany({
    where: { companyId, id: { in: uniqueIds } },
    include: {
      runs: {
        select: {
          id: true,
          status: true,
          disbursementBatches: { select: { id: true, status: true } },
          payments: { select: { id: true, status: true } },
        },
      },
    },
  });

  const deletable: typeof periods = [];
  const skipped: SkippedPeriod[] = [];

  for (const period of periods) {
    if (period.status === "CLOSED") {
      skipped.push({
        id: period.id,
        periodKey: period.periodKey,
        reason: "Period is closed.",
      });
      continue;
    }

    const lockedRun = period.runs.find((r) => LOCKED_RUN_STATUSES.has(r.status));
    if (lockedRun) {
      skipped.push({
        id: period.id,
        periodKey: period.periodKey,
        reason: `Has a ${lockedRun.status.toLowerCase()} payroll run.`,
      });
      continue;
    }

    const hasPaidBatch = period.runs.some((r) =>
      r.disbursementBatches.some((b) => b.status === "PAID" || b.status === "APPROVED" || b.status === "SUBMITTED"),
    );
    if (hasPaidBatch) {
      skipped.push({
        id: period.id,
        periodKey: period.periodKey,
        reason: "Has a submitted, approved, or paid disbursement batch.",
      });
      continue;
    }

    const hasPaidPayment = period.runs.some((r) =>
      r.payments.some((p) => p.status === "PAID"),
    );
    if (hasPaidPayment) {
      skipped.push({
        id: period.id,
        periodKey: period.periodKey,
        reason: "Has paid employee payment records.",
      });
      continue;
    }

    deletable.push(period);
  }

  if (deletable.length > 0) {
    const deletablePeriodIds = deletable.map((p) => p.id);
    const draftRunIds = deletable.flatMap((p) => p.runs.map((r) => r.id));
    const draftBatchIds = deletable.flatMap((p) =>
      p.runs.flatMap((r) => r.disbursementBatches.map((b) => b.id)),
    );

    await prisma.$transaction(async (tx) => {
      if (draftRunIds.length > 0) {
        await tx.adjustmentEntry.deleteMany({
          where: {
            OR: [
              { payrollRunId: { in: draftRunIds } },
              ...(draftBatchIds.length > 0 ? [{ disbursementBatchId: { in: draftBatchIds } }] : []),
            ],
          },
        });
        await tx.employeePayment.deleteMany({
          where: {
            payrollRunId: { in: draftRunIds },
            status: { not: "PAID" },
          },
        });
        if (draftBatchIds.length > 0) {
          await tx.disbursementItem.deleteMany({
            where: { batchId: { in: draftBatchIds } },
          });
          await tx.disbursementBatch.deleteMany({
            where: { id: { in: draftBatchIds } },
          });
        }
        await tx.payrollLineItem.deleteMany({
          where: { runId: { in: draftRunIds } },
        });
        await tx.payrollRun.deleteMany({
          where: { id: { in: draftRunIds } },
        });
      }
      await tx.payrollPeriod.deleteMany({
        where: { companyId, id: { in: deletablePeriodIds } },
      });
    });
  }

  const deletedIds = deletable.map((p) => p.id);
  const deletedKeys = deletable.map((p) => p.periodKey);

  let message: string;
  if (deletedIds.length > 0 && skipped.length === 0) {
    message = `Deleted ${deletedIds.length} ${deletedIds.length === 1 ? "period" : "periods"}.`;
  } else if (deletedIds.length > 0 && skipped.length > 0) {
    message = `Deleted ${deletedIds.length} ${deletedIds.length === 1 ? "period" : "periods"}. Skipped ${skipped.map((s) => `${s.periodKey} (${s.reason.replace(/\.$/, "")})`).join(", ")}.`;
  } else if (skipped.length > 0) {
    message = `Could not delete ${skipped[0]!.periodKey}: ${skipped[0]!.reason}`;
  } else {
    message = "No matching periods found.";
  }

  return { deletedIds, deletedKeys, skipped, message };
}
