import type { PayrollCycle } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import type { SettingsStore } from "./types";

export const payrollSettings: SettingsStore = {
  async load(companyId) {
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: {
        payrollCycle: true,
        autoGeneratePayrollPeriods: true,
        periodGenerationHorizon: true,
        cashDisbursementOnly: true,
      },
    });
    return {
      payrollCycle: company?.payrollCycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly",
      autoGeneratePayrollPeriods: company?.autoGeneratePayrollPeriods ?? true,
      periodGenerationHorizon: String(company?.periodGenerationHorizon ?? 3),
      cashDisbursementOnly: Boolean(company?.cashDisbursementOnly),
    };
  },

  async save(tx, actor, changes) {
    const data: {
      payrollCycle?: PayrollCycle;
      autoGeneratePayrollPeriods?: boolean;
      periodGenerationHorizon?: number;
      cashDisbursementOnly?: boolean;
    } = {};

    if (typeof changes.payrollCycle === "string") {
      data.payrollCycle = changes.payrollCycle === "Fortnightly" ? "FORTNIGHTLY" : "MONTHLY";
    }
    if (typeof changes.autoGeneratePayrollPeriods === "boolean") {
      data.autoGeneratePayrollPeriods = changes.autoGeneratePayrollPeriods;
    }
    if (changes.periodGenerationHorizon !== undefined) {
      data.periodGenerationHorizon = Math.max(1, Math.min(12, Number(changes.periodGenerationHorizon) || 3));
    }
    if (typeof changes.cashDisbursementOnly === "boolean") {
      data.cashDisbursementOnly = changes.cashDisbursementOnly;
    }

    if (Object.keys(data).length > 0) {
      await tx.company.update({
        where: { id: actor.companyId },
        data,
      });
    }
  },
};
