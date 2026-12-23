import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

import { deletePayrollPeriods } from "./delete-periods";

function makePrisma(periods: Array<Record<string, unknown>>) {
  const tx = {
    adjustmentEntry: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    employeePayment: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    disbursementItem: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    disbursementBatch: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    payrollLineItem: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    payrollRun: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    payrollPeriod: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma = {
    payrollPeriod: {
      findMany: vi.fn().mockResolvedValue(periods),
    },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<void>) => fn(tx)),
  } as unknown as PrismaClient;
  return { prisma, tx };
}

describe("deletePayrollPeriods", () => {
  it("deletes open periods with draft runs in strict FK order and skips closed or approved periods", async () => {
    const { prisma, tx } = makePrisma([
      {
        id: "p-draft",
        periodKey: "2026-11",
        status: "DRAFT",
        runs: [
          {
            id: "r-draft",
            status: "DRAFT",
            disbursementBatches: [{ id: "b-draft", status: "DRAFT" }],
            payments: [{ id: "lp-due", status: "DUE" }],
          },
        ],
      },
      {
        id: "p-closed",
        periodKey: "2026-10",
        status: "CLOSED",
        runs: [],
      },
      {
        id: "p-approved",
        periodKey: "2026-12",
        status: "DRAFT",
        runs: [
          {
            id: "r-appr",
            status: "APPROVED",
            disbursementBatches: [],
            payments: [],
          },
        ],
      },
    ]);

    const res = await deletePayrollPeriods(prisma, "co-1", ["p-draft", "p-closed", "p-approved"]);

    expect(res.deletedIds).toEqual(["p-draft"]);
    expect(res.skipped).toEqual([
      { id: "p-closed", periodKey: "2026-10", reason: "Period is closed." },
      { id: "p-approved", periodKey: "2026-12", reason: "Has a approved payroll run." },
    ]);
    expect(tx.adjustmentEntry.deleteMany).toHaveBeenCalledOnce();
    expect(tx.employeePayment.deleteMany).toHaveBeenCalledOnce();
    expect(tx.disbursementItem.deleteMany).toHaveBeenCalledOnce();
    expect(tx.disbursementBatch.deleteMany).toHaveBeenCalledOnce();
    expect(tx.payrollLineItem.deleteMany).toHaveBeenCalledOnce();
    expect(tx.payrollRun.deleteMany).toHaveBeenCalledOnce();
    expect(tx.payrollPeriod.deleteMany).toHaveBeenCalledWith({
      where: { companyId: "co-1", id: { in: ["p-draft"] } },
    });
  });

  it("skips transaction when no periods are deletable", async () => {
    const { prisma } = makePrisma([
      { id: "p-closed", periodKey: "2026-09", status: "CLOSED", runs: [] },
    ]);

    const res = await deletePayrollPeriods(prisma, "co-1", ["p-closed"]);
    expect(res.deletedIds).toEqual([]);
    expect(res.skipped).toHaveLength(1);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
