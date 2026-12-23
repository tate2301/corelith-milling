import { z } from "zod";

import type { SettingsPage } from "./types";

/**
 * Management › Workforce and pay › Payroll settings (`/management/payroll/settings`):
 * pay cycle, initial period horizon, and disbursement rules on core's flagship
 * SettingsFrame (00-foundations 5.10).
 */

export const payrollPage: SettingsPage = {
  title: "Payroll settings",
  read: ["hr.payroll", "view"],
  change: ["hr.payroll", "update"],
  whoCanChange: "Owners and managers.",
  sections: [
    {
      title: "Pay cycle & periods",
      fields: [
        {
          id: "payrollCycle",
          t: "seg",
          l: "Default pay cycle",
          o: ["Monthly", "Fortnightly"],
          h: "Used when seeding periods and calculating standard pay runs.",
        },
        {
          id: "autoGeneratePayrollPeriods",
          t: "toggle",
          l: "Auto-seed initial periods",
          h: "Seeds future periods when a workspace has none yet. Deleted periods are never resurrected.",
        },
        {
          id: "periodGenerationHorizon",
          t: "text",
          l: "Period seed horizon",
          half: true,
          mono: true,
          inputMode: "numeric",
          h: "Number of upcoming periods (1–12) created when seeding.",
        },
      ],
    },
    {
      title: "Disbursements",
      fields: [
        {
          id: "cashDisbursementOnly",
          t: "toggle",
          l: "Cash disbursement only",
          h: "Restrict new payout batches to cash envelopes instead of bank or mobile money.",
        },
      ],
    },
  ],
  aside: [
    {
      title: "What this governs",
      bullets: [
        "New payroll periods created from the seed action follow the default cycle and horizon.",
        "Individual employees can still be paid in USD, ZiG, or a split of both currencies.",
        "Approved payroll runs can raise Finance funding requisitions directly in Books.",
      ],
    },
    {
      title: "Related setup",
      text: "Configure ZIMRA PAYE brackets, NSSA caps, and NEC levies in Statutory tables.",
      link: { label: "Statutory tables", href: "/management/payroll/statutory" },
    },
    {
      title: "Who can change this",
      text: "Owners and managers.",
    },
  ],
  schema: z.object({
    payrollCycle: z.enum(["Monthly", "Fortnightly"], { message: "Choose Monthly or Fortnightly." }),
    autoGeneratePayrollPeriods: z.boolean(),
    periodGenerationHorizon: z.coerce
      .number()
      .int("Enter a whole number between 1 and 12.")
      .min(1, "Enter at least 1.")
      .max(12, "Maximum horizon is 12 periods."),
    cashDisbursementOnly: z.boolean(),
  }),
  invalidates: [["payroll-config"], ["payroll"], ["payroll-periods"]],
};
