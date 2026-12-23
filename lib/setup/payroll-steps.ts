/**
 * Guided setup — the payroll track's writes (SU-Payroll-1, SU-Payroll-2,
 * SU-Payroll-3).
 *
 * Every step's "Writes" column, as one server-side module. The screens in
 * `components/setup/step-screens/payroll.tsx` post to
 * `/api/setup/step/payroll`, which dispatches here; nothing in this file
 * knows about HTTP.
 *
 * The gaps this closes (SU-Gaps): **#3** the per-employee tax and NSSA numbers
 * had no write path — `writeCycleAndTax` is it; **#4** a manager can correct a
 * statutory rate — `correctPayeBand` touches one band and nothing else; **#6**
 * one person cannot pay alone — `payOutCash` refuses when the cash custodian is
 * the run's approver; **#11** open periods — `openPeriod` finds or opens the
 * `AccountingPeriod` an entry falls in.
 *
 * The payroll arithmetic is not here and is not rewritten: `assembleSalaryRun`
 * (which resolves the profiles, rules and statutory tables and runs
 * `computePayroll`) is reused verbatim, exactly as
 * `/api/payroll/periods/[id]/generate-run` uses it. The statutory seed is the
 * existing `seedZimbabweStatutoryPack` ("From 1 Jan 2026"), not a new table.
 */

import { Prisma } from "@prisma/client";
import type { EmployeePosition } from "@prisma/client";

import { ensureHrPayrollDefaults } from "@/lib/hr/bootstrap";
import { assembleSalaryRun } from "@/lib/hr/payroll/assemble";
import { runTotals } from "@/lib/hr/payroll/engine";
import { periodLabel } from "@/lib/hr/statutory/tables";
import { money, resolveBaseCurrency, resolveExchangeRate, sumMoney, toBaseAmount, ZERO } from "@/lib/money";
import { generateDisbursementCode } from "@/lib/payroll/disbursements";
import { prisma } from "@/lib/prisma";
import { createApprovalAction } from "@/lib/workflow/approvals";
import { deriveCyclePeriodKey, deriveCycleWindow } from "@/lib/workflow/periods";

/**
 * A refusal the API translates, not a crash. `status` is the HTTP status the
 * route answers with: 400 for a payload the board would not ask for, 404 when
 * the record is not this workspace's, 409 when the record's state refuses.
 */
export class SetupStepRefusal extends Error {
  constructor(message: string, readonly status: number = 409) {
    super(message);
    this.name = "SetupStepRefusal";
  }
}

/** The positions a payroll setup hires (SU-Payroll-1: Cashier, Manager, Cleaner). */
export const SETUP_EMPLOYEE_POSITIONS: readonly EmployeePosition[] = [
  "MANAGER",
  "SUPERVISOR",
  "CASHIER",
  "CLERK",
  "STOREKEEPER",
  "SUPPORT_STAFF",
  "ACCOUNTANT",
  "ADMINISTRATOR",
  "BUYER",
  "SALES_REP",
  "DRIVER",
  "TECHNICIAN",
  "OPERATOR",
];

const POSITION_SET = new Set<string>(SETUP_EMPLOYEE_POSITIONS);

/** "Monthly" / "Fortnightly" — the Done card's own word for the cycle. */
export function cycleLabel(cycle: string): string {
  return cycle.charAt(0).toUpperCase() + cycle.slice(1).toLowerCase();
}

/* ---------------------------------------------------------------------- *
 * 1 · Employees (SU-Payroll-1): Employee, Photo, Next of kin.
 * ---------------------------------------------------------------------- */

const EMPLOYEE_ID_PREFIX = "EMP-";
const EMPLOYEE_ID_PAD = 4;

/**
 * `EMP-0001`, `EMP-0002`, … — the same sequence `app/api/employees/route.ts`
 * generates, so a setup-created employee and an HR-created one cannot collide.
 */
async function nextEmployeeId(companyId: string) {
  const employees = await prisma.employee.findMany({
    where: { companyId },
    select: { employeeId: true },
  });

  let max = 0;
  const existing = new Set<string>();
  for (const employee of employees) {
    existing.add(employee.employeeId);
    const match = employee.employeeId.match(/^EMP-(\d+)$/i);
    if (match) max = Math.max(max, Number(match[1]));
  }

  let next = max + 1;
  let candidate = `${EMPLOYEE_ID_PREFIX}${String(next).padStart(EMPLOYEE_ID_PAD, "0")}`;
  while (existing.has(candidate)) {
    next += 1;
    candidate = `${EMPLOYEE_ID_PREFIX}${String(next).padStart(EMPLOYEE_ID_PAD, "0")}`;
  }
  return candidate;
}

export type WriteEmployeeInput = {
  name: string;
  phone: string;
  position?: EmployeePosition;
  nextOfKinName?: string;
  nextOfKinPhone?: string;
  villageOfOrigin?: string;
  /** A data URL off the upload field, or any URL. Stored as `passportPhotoUrl`. */
  photoUrl?: string;
  /** ISO — the elderly persons' tax credit turns on it (SU-Gaps #3). */
  dateOfBirth?: string;
};

/**
 * Create an Employee. The board's blocked-by sentence is the validation:
 * "Name, phone, next of kin, village and photo are all required."
 */
export async function writeEmployee(companyId: string, input: WriteEmployeeInput) {
  const name = input.name?.trim() ?? "";
  const phone = input.phone?.trim() ?? "";
  const nextOfKinName = input.nextOfKinName?.trim() ?? "";
  const nextOfKinPhone = input.nextOfKinPhone?.trim() ?? "";
  const villageOfOrigin = input.villageOfOrigin?.trim() ?? "";
  const photoUrl = input.photoUrl?.trim() ?? "";
  const missing = [
    !name && "name",
    !phone && "phone",
    !nextOfKinName && "next of kin",
    !nextOfKinPhone && "next of kin phone",
    !villageOfOrigin && "village",
    !photoUrl && "photo",
  ].filter(Boolean);
  if (missing.length > 0) {
    throw new SetupStepRefusal(
      "Name, phone, next of kin, village and photo are all required",
      400,
    );
  }

  const position = input.position ?? "SUPPORT_STAFF";
  if (!POSITION_SET.has(position)) {
    throw new SetupStepRefusal("Not a position this setup hires", 400);
  }

  const employee = await prisma.employee.create({
    data: {
      companyId,
      employeeId: await nextEmployeeId(companyId),
      name,
      phone,
      nextOfKinName,
      nextOfKinPhone,
      villageOfOrigin,
      passportPhotoUrl: photoUrl,
      position,
      ...(input.dateOfBirth ? { dateOfBirth: new Date(input.dateOfBirth) } : {}),
    },
    select: { id: true, employeeId: true, name: true },
  });
  return employee;
}

/* ---------------------------------------------------------------------- *
 * 2 · Pay (SU-Payroll-1): Salary template, Approved pay profile, Allowances.
 * ---------------------------------------------------------------------- */

export type PayTemplateInput = {
  name: string;
  position?: EmployeePosition;
  baseAmount: number;
  currency?: string;
};

export type PayAssignmentInput = {
  employeeId: string;
  baseAmount?: number;
  /** "Transport 20.00" — the employee's own allowances, per the board's rows. */
  extras?: Array<{ label: string; amount: number }>;
};

/**
 * A template for the position, and one employee's approved pay against it.
 *
 * The template is upserted by name (`@@unique([companyId, name])`), so the
 * board's "Cashier · US$ 250" row is the same template every cashier is
 * assigned from. The assignment supersedes the employee's previous active
 * profile rather than accumulating alongside it, and re-writing the extras
 * deactivates the employee's previous allowance rules rather than stacking a
 * second "Transport 20.00" on top of the first.
 *
 * `assignment` is optional: saving a bare template (the board's "New template"
 * form) must not have to invent an employee to attach to.
 */
export async function writePayProfile(
  companyId: string,
  actingUserId: string,
  input: { template: PayTemplateInput; assignment?: PayAssignmentInput },
) {
  const name = input.template.name?.trim() ?? "";
  if (!name) throw new SetupStepRefusal("A salary template needs a name", 400);

  const position = input.template.position ?? "SUPPORT_STAFF";
  if (!POSITION_SET.has(position)) {
    throw new SetupStepRefusal("Not a position this setup hires", 400);
  }

  const currency = (input.template.currency ?? "USD").trim().toUpperCase();
  const templateBase = money(input.template.baseAmount ?? 0);
  if (templateBase.lessThanOrEqualTo(0)) {
    throw new SetupStepRefusal("Base pay has to be more than zero", 400);
  }

  const template = await prisma.compensationTemplate.upsert({
    where: { companyId_name: { companyId, name } },
    update: { position, baseAmount: Number(templateBase), currency },
    create: {
      companyId,
      name,
      position,
      baseAmount: Number(templateBase),
      currency,
      createdById: actingUserId,
    },
    select: { id: true },
  });

  if (!input.assignment) return { templateId: template.id, name, position };

  const employee = await prisma.employee.findFirst({
    where: { id: input.assignment.employeeId, companyId },
    select: { id: true, name: true },
  });
  if (!employee) throw new SetupStepRefusal("Not an employee this workspace pays", 404);

  const baseAmount = money(input.assignment.baseAmount ?? Number(templateBase));
  if (baseAmount.lessThanOrEqualTo(0)) {
    throw new SetupStepRefusal("Base pay has to be more than zero", 400);
  }

  // Transport allowances are taxable earnings in Zimbabwe; a non-taxable
  // allowance is the accountant's call to make on the compensation screen,
  // not setup's to guess.
  const extras = (input.assignment.extras ?? [])
    .map((extra) => ({ label: extra.label?.trim() ?? "", amount: money(extra.amount ?? 0) }))
    .filter((extra) => extra.label && extra.amount.greaterThan(0));

  const now = new Date();
  const profileId = await prisma.$transaction(async (tx) => {
    // The employee's one active profile: supersede, do not accumulate.
    await tx.compensationProfile.updateMany({
      where: { employeeId: employee.id, status: "ACTIVE" },
      data: { status: "INACTIVE" },
    });
    // …and their previous allowance rules, so a re-save does not pay Transport twice.
    await tx.compensationRule.updateMany({
      where: { employeeId: employee.id, type: "ALLOWANCE", isActive: true },
      data: { isActive: false },
    });

    const profile = await tx.compensationProfile.create({
      data: {
        employeeId: employee.id,
        baseAmount,
        currency,
        effectiveFrom: now,
        status: "ACTIVE",
        workflowStatus: "APPROVED",
        notes: `From salary template "${name}" (guided setup).`,
        createdById: actingUserId,
        submittedById: actingUserId,
        submittedAt: now,
        approvedById: actingUserId,
        approvedAt: now,
      },
      select: { id: true },
    });

    for (const extra of extras) {
      await tx.compensationRule.create({
        data: {
          companyId,
          name: extra.label,
          type: "ALLOWANCE",
          calcMethod: "FIXED",
          value: extra.amount,
          taxable: true,
          currency,
          sequence: 30,
          statutoryKey: null,
          isActive: true,
          workflowStatus: "APPROVED",
          employeeId: employee.id,
          createdById: actingUserId,
          approvedById: actingUserId,
          approvedAt: now,
        },
      });
    }

    await createApprovalAction(tx, {
      companyId,
      entityType: "COMPENSATION_PROFILE",
      entityId: profile.id,
      action: "APPROVE",
      actedById: actingUserId,
      fromStatus: "SUBMITTED",
      toStatus: "APPROVED",
      note: `${employee.name}'s pay approved from salary template "${name}" (guided setup).`,
    });

    return profile.id;
  });

  return { templateId: template.id, profileId, name, position };
}

/* ---------------------------------------------------------------------- *
 * 3 · Cycle and tax (SU-Payroll-2): Pay cycle, Tax and NSSA numbers.
 * ---------------------------------------------------------------------- */

export type CycleAndTaxInput = {
  cycle: "MONTHLY" | "FORTNIGHTLY";
  /** US$ or ZWG — the currency the run is paid in. */
  paidIn: string;
  /** The per-employee write path SU-Gaps #3 said was missing. */
  numbers?: Array<{ employeeId: string; taxNumber?: string; nssaNumber?: string }>;
};

/**
 * Set the cycle, the pay currency, and per-employee ZIMRA/NSSA numbers; and
 * make sure the statutory tables are on file. The seed is the existing
 * Zimbabwe pack — "From 1 Jan 2026", labelled `isSeeded`, never overwriting a
 * table the workspace entered or corrected itself.
 */
export async function writeCycleAndTax(companyId: string, input: CycleAndTaxInput) {
  if (input.cycle !== "MONTHLY" && input.cycle !== "FORTNIGHTLY") {
    throw new SetupStepRefusal("Monthly and fortnightly only", 400);
  }
  const paidIn = (input.paidIn ?? "").trim().toUpperCase();
  if (paidIn !== "USD" && paidIn !== "ZWG") {
    throw new SetupStepRefusal("Pay is in US$ or ZWG", 400);
  }

  await prisma.company.update({
    where: { id: companyId },
    data: { payrollCycle: input.cycle },
  });

  // "Paid in" is the currency a profile without one of its own pays in — the
  // engine's own fallback (`profile.currency || employee.defaultCurrency`).
  await prisma.employee.updateMany({
    where: { companyId, isActive: true },
    data: { defaultCurrency: paidIn },
  });

  // The identity write path (SU-Gaps #3): BP number for ZIMRA, membership
  // number for NSSA. Scoped to the workspace; a foreign id writes nothing.
  let numbersWritten = 0;
  for (const number of input.numbers ?? []) {
    if (!number?.employeeId) continue;
    const taxNumber = number.taxNumber?.trim();
    const nssaNumber = number.nssaNumber?.trim();
    if (!taxNumber && !nssaNumber) continue;
    const result = await prisma.employee.updateMany({
      where: { id: number.employeeId, companyId },
      data: {
        ...(taxNumber ? { taxNumber } : {}),
        ...(nssaNumber ? { nssaNumber } : {}),
      },
    });
    numbersWritten += result.count;
  }

  // "Statutory tables must be on file" (the first run's blocker): seed them if
  // the workspace has none. Idempotent and conservative — see `lib/hr/bootstrap`.
  const seeded = await ensureHrPayrollDefaults(companyId);

  return { cycle: input.cycle, paidIn, numbersWritten, tablesSeeded: !seeded.skipped };
}

/**
 * 4 (SU-Gaps #4): a manager corrects one statutory band.
 *
 * Only the band asked for, only the fields given, and only when the band is on
 * this workspace's own table. The seeded pack is labelled and dated so a
 * correction is visible as one; this is the write that makes it.
 */
export async function correctPayeBand(
  companyId: string,
  input: {
    bandId: string;
    rate?: number;
    lowerBound?: number;
    upperBound?: number | null;
  },
) {
  const band = await prisma.payeBand.findUnique({
    where: { id: input.bandId },
    select: { id: true, table: { select: { companyId: true, label: true } } },
  });
  if (!band || band.table.companyId !== companyId) {
    throw new SetupStepRefusal("Not a band on this workspace's tables", 404);
  }

  const data: Prisma.PayeBandUpdateInput = {};
  if (input.rate !== undefined) data.ratePercent = money(input.rate);
  if (input.lowerBound !== undefined) data.lowerBound = money(input.lowerBound);
  if (input.upperBound !== undefined) {
    data.upperBound = input.upperBound === null ? null : money(input.upperBound);
  }
  if (Object.keys(data).length === 0) {
    throw new SetupStepRefusal("Nothing to correct", 400);
  }

  const updated = await prisma.payeBand.update({
    where: { id: band.id },
    data,
  });
  return {
    bandId: updated.id,
    ratePercent: Number(updated.ratePercent),
    lowerBound: Number(updated.lowerBound),
    upperBound: updated.upperBound === null ? null : Number(updated.upperBound),
  };
}

/* ---------------------------------------------------------------------- *
 * Open periods (SU-Gaps #11): the AccountingPeriod an entry falls in.
 * ---------------------------------------------------------------------- */

/**
 * Find or open the `AccountingPeriod` covering one calendar month.
 *
 * Idempotent: an OPEN period covering the month is returned as-is, twice in a
 * row if asked. Never touches a CLOSED one: a closed period is the books'
 * answer, and setup does not get to reopen it — the call returns the closed
 * period with `opened: false` and the caller says so.
 */
export async function openPeriod(companyId: string, input: { year: number; month: number }) {
  const start = new Date(Date.UTC(input.year, input.month - 1, 1));
  const end = new Date(Date.UTC(input.year, input.month, 0, 23, 59, 59, 999));

  const overlapping = await prisma.accountingPeriod.findMany({
    where: { companyId, startDate: { lte: end }, endDate: { gte: start } },
    orderBy: { startDate: "asc" },
    select: { id: true, status: true },
  });

  const closed = overlapping.find((period) => period.status === "CLOSED");
  if (closed) return { periodId: closed.id, status: "CLOSED" as const, opened: false };

  const open = overlapping.find((period) => period.status === "OPEN");
  if (open) return { periodId: open.id, status: "OPEN" as const, opened: false };

  const created = await prisma.accountingPeriod.create({
    data: { companyId, startDate: start, endDate: end, status: "OPEN" },
    select: { id: true },
  });
  return { periodId: created.id, status: "OPEN" as const, opened: true };
}

/* ---------------------------------------------------------------------- *
 * 4 · First pay run (SU-Payroll-2): Pay run, Approval.
 * ---------------------------------------------------------------------- */

/**
 * Create this period's run and approve it — the setup flow's one click, which
 * the full product splits into generate → submit → approve.
 *
 * The computation is `assembleSalaryRun`'s (the same engine
 * `/api/payroll/periods/[id]/generate-run` runs): gross from the approved
 * profile and its allowance rules, PAYE from the bands, NSSA at its capped
 * base, the AIDS levy at 3% of the PAYE — with the FX rate frozen on every
 * line exactly as the production route freezes it.
 */
export async function createAndApproveRun(
  companyId: string,
  input: { actingUserId: string; periodId?: string },
) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { payrollCycle: true },
  });
  if (!company) throw new SetupStepRefusal("No workspace to run payroll for", 404);

  // The period the run falls in: the one asked for, the newest on file, or
  // this month opened for the company's own cycle.
  let period: { id: string; periodKey: string; startDate: Date; endDate: Date; status: string } | null =
    input.periodId
      ? await prisma.payrollPeriod.findFirst({
          where: { id: input.periodId, companyId },
          orderBy: { startDate: "desc" },
          select: { id: true, periodKey: true, startDate: true, endDate: true, status: true },
        })
      : await prisma.payrollPeriod.findFirst({
          where: { companyId },
          orderBy: { startDate: "desc" },
          select: { id: true, periodKey: true, startDate: true, endDate: true, status: true },
        });

  if (input.periodId && !period) {
    throw new SetupStepRefusal("Not a period this workspace runs", 404);
  }

  if (!period) {
    const window = deriveCycleWindow(new Date(), company.payrollCycle);
    const created = await prisma.payrollPeriod.create({
      data: {
        companyId,
        periodKey: deriveCyclePeriodKey(window.startDate, company.payrollCycle),
        cycle: company.payrollCycle,
        startDate: window.startDate,
        endDate: window.endDate,
        dueDate: window.endDate,
        periodPurpose: "STANDARD",
        createdById: input.actingUserId,
      },
      select: { id: true, periodKey: true, startDate: true, endDate: true, status: true },
    });
    period = created;
  } else if (period.status === "CLOSED") {
    throw new SetupStepRefusal("The period is closed; a run cannot fall in it", 409);
  }

  const periodStart = new Date(period.startDate);
  const periodEnd = new Date(period.endDate);

  // SU-Gaps #11: the books' period for the run has to be open before anything
  // can be posted into it.
  await openPeriod(companyId, {
    year: periodStart.getUTCFullYear(),
    month: periodStart.getUTCMonth() + 1,
  });

  // The statutory tables, if the cycle step has not already seeded them.
  await ensureHrPayrollDefaults(companyId);

  const assembled = await assembleSalaryRun({
    companyId,
    periodStart,
    periodEnd,
    appliesToContractorsOnly: false,
  });

  // "Statutory tables must be on file" is the board's blocker sentence; the
  // gaps are the engine's own, every one of them, not a paraphrase.
  if (assembled.gaps.length > 0) {
    throw new SetupStepRefusal(`Statutory tables must be on file — ${assembled.gaps.join("; ")}`);
  }
  if (assembled.lines.length === 0) {
    throw new SetupStepRefusal("No employee has approved pay to run");
  }

  // Freeze the FX rate per currency, as the production route does, so a payslip
  // reprinted next year shows the rate it was actually computed at.
  const baseCurrency = await resolveBaseCurrency(companyId);
  const rateByCurrency = new Map<string, Prisma.Decimal>();
  for (const currency of new Set(assembled.lines.flatMap((line) => line.payroll.slices.map((slice) => slice.currency)))) {
    rateByCurrency.set(
      currency,
      await resolveExchangeRate({ companyId, currency, baseCurrency, on: periodEnd }),
    );
  }

  const lineItems = assembled.lines.flatMap((line) =>
    line.payroll.slices.map((slice) => {
      const exchangeRate = rateByCurrency.get(slice.currency)!;
      return {
        employeeId: line.employee.id,
        compensationProfileId: line.profile.id,
        baseAmount: money(line.profile.baseAmount),
        variableAmount: ZERO,
        allowancesTotal: slice.allowancesTotal,
        deductionsTotal: slice.deductionsTotal,
        grossAmount: slice.grossAmount,
        netAmount: slice.netAmount,
        taxableGross: slice.taxableGross,
        employerCost: slice.employerCost,
        currency: slice.currency,
        exchangeRate,
        netBaseAmount: toBaseAmount(slice.netAmount, exchangeRate),
        notes: `Salary run for ${line.employee.name}.`,
        components: slice.components.map((component) => ({
          ruleId: component.ruleId,
          name: component.name,
          type: component.type,
          calcMethod: component.calcMethod,
          rateOrAmount: component.rateOrAmount,
          amount: component.amount,
          isTaxable: component.isTaxable,
          statutoryKey: component.statutoryKey,
          sequence: component.sequence,
          basis: component.basis,
        })),
      };
    }),
  );
  const totals = runTotals(assembled.lines.map((line) => line.payroll));

  const now = new Date();
  const run = await prisma.$transaction(async (tx) => {
    // Regenerating the setup's draft replaces it; an approved run is never touched.
    await tx.payrollRun.deleteMany({ where: { periodId: period!.id, status: "DRAFT" } });

    const last = await tx.payrollRun.findFirst({
      where: { periodId: period!.id },
      orderBy: { runNumber: "desc" },
      select: { runNumber: true },
    });

    const created = await tx.payrollRun.create({
      data: {
        companyId,
        periodId: period!.id,
        runNumber: (last?.runNumber ?? 0) + 1,
        status: "DRAFT",
        notes: "First payroll run (guided setup).",
        grossTotal: totals.grossTotal,
        allowancesTotal: totals.allowancesTotal,
        deductionsTotal: totals.deductionsTotal,
        netTotal: totals.netTotal,
        employerCostTotal: totals.employerCostTotal,
        createdById: input.actingUserId,
        lineItems: {
          create: lineItems.map((line) => ({
            employeeId: line.employeeId,
            compensationProfileId: line.compensationProfileId,
            baseAmount: line.baseAmount,
            variableAmount: line.variableAmount,
            allowancesTotal: line.allowancesTotal,
            deductionsTotal: line.deductionsTotal,
            grossAmount: line.grossAmount,
            netAmount: line.netAmount,
            taxableGross: line.taxableGross,
            employerCost: line.employerCost,
            currency: line.currency,
            exchangeRate: line.exchangeRate,
            netBaseAmount: line.netBaseAmount,
            notes: line.notes,
            components:
              line.components.length > 0
                ? {
                    create: line.components.map((component) => ({
                      ruleId: component.ruleId ?? undefined,
                      name: component.name,
                      type: component.type,
                      calcMethod: component.calcMethod,
                      rateOrAmount: component.rateOrAmount,
                      amount: component.amount,
                      isTaxable: component.isTaxable,
                      statutoryKey: component.statutoryKey ?? undefined,
                      sequence: component.sequence,
                      basis: component.basis ?? undefined,
                    })),
                  }
                : undefined,
          })),
        },
      },
      select: { id: true },
    });

    await createApprovalAction(tx, {
      companyId,
      entityType: "PAYROLL_RUN",
      entityId: created.id,
      action: "CREATE",
      actedById: input.actingUserId,
      toStatus: "DRAFT",
      note: "First payroll run generated from approved pay and the statutory tables (guided setup).",
    });

    // Setup walks the owner to the payslip (rule 01), so the workflow's three
    // steps happen in one click — but each still leaves its own audit row.
    const approved = await tx.payrollRun.update({
      where: { id: created.id },
      data: {
        status: "APPROVED",
        submittedById: input.actingUserId,
        submittedAt: now,
        approvedById: input.actingUserId,
        approvedAt: now,
      },
      select: { id: true, status: true },
    });

    await createApprovalAction(tx, {
      companyId,
      entityType: "PAYROLL_RUN",
      entityId: approved.id,
      action: "SUBMIT",
      actedById: input.actingUserId,
      fromStatus: "DRAFT",
      toStatus: "SUBMITTED",
      note: "First payroll run submitted (guided setup).",
    });
    await createApprovalAction(tx, {
      companyId,
      entityType: "PAYROLL_RUN",
      entityId: approved.id,
      action: "APPROVE",
      actedById: input.actingUserId,
      fromStatus: "SUBMITTED",
      toStatus: "APPROVED",
      note: "First payroll run approved (guided setup).",
    });

    return approved;
  });

  return {
    runId: run.id,
    periodId: period.id,
    label: periodLabel(periodStart),
    status: run.status,
    people: assembled.lines.length,
    grossTotal: Number(totals.grossTotal),
    netTotal: Number(totals.netTotal),
  };
}

/* ---------------------------------------------------------------------- *
 * 5 · Pay and payslips (SU-Payroll-3): Cash batch, Payslips.
 * ---------------------------------------------------------------------- */

export type PayOutResult =
  | { refused: true; reason: string }
  | {
      refused: false;
      batchId: string;
      code: string;
      totalAmount: number;
      currency: string;
      itemCount: number;
    };

/**
 * Pay an approved run out in cash, under a named custodian.
 *
 * **One person cannot pay alone (SU-Gaps #6):** the cash custodian must be
 * somebody other than the run's approver. When they are the same person the
 * call refuses — it does not throw — with the board's own sentence, and the
 * API answers 409 with it. Cash only: setup pays at the tin, which is also
 * the only method the disbursement route itself will write.
 */
export async function payOutCash(
  companyId: string,
  input: { runId?: string; cashCustodianId: string; actingUserId?: string },
): Promise<PayOutResult> {
  const run = input.runId
    ? await prisma.payrollRun.findUnique({
        where: { id: input.runId },
        select: {
          id: true,
          companyId: true,
          status: true,
          approvedById: true,
          lineItems: {
            select: {
              id: true,
              employeeId: true,
              netAmount: true,
              netBaseAmount: true,
              currency: true,
              exchangeRate: true,
            },
          },
        },
      })
    : await prisma.payrollRun.findFirst({
        where: { companyId, status: { in: ["APPROVED", "POSTED"] } },
        orderBy: { approvedAt: "desc" },
        select: {
          id: true,
          companyId: true,
          status: true,
          approvedById: true,
          lineItems: {
            select: {
              id: true,
              employeeId: true,
              netAmount: true,
              netBaseAmount: true,
              currency: true,
              exchangeRate: true,
            },
          },
        },
      });

  if (!run || run.companyId !== companyId) {
    return { refused: true, reason: "No approved run to pay" };
  }
  if (run.status !== "APPROVED" && run.status !== "POSTED") {
    return { refused: true, reason: "The run must be approved before it is paid" };
  }

  const custodian = await prisma.user.findUnique({
    where: { id: input.cashCustodianId },
    select: { id: true, name: true, companyId: true },
  });
  if (!custodian || custodian.companyId !== companyId) {
    return { refused: true, reason: "The cash custodian has to work here" };
  }

  // SU-Gaps #6 — the refusal the board draws: "Needs a second person".
  if (custodian.id === run.approvedById) {
    return { refused: true, reason: "Needs a second person" };
  }

  const existing = await prisma.disbursementBatch.findFirst({
    where: {
      companyId,
      payrollRunId: run.id,
      status: { in: ["SUBMITTED", "APPROVED", "PAID"] },
    },
    select: { id: true, status: true },
  });
  if (existing) {
    return { refused: true, reason: `The run already has a batch (${existing.status.toLowerCase()})` };
  }

  const items = run.lineItems;
  if (items.length === 0) {
    return { refused: true, reason: "The run pays nobody" };
  }
  // A batch is one currency, exactly as the disbursement route insists — a
  // total that added US$ to ZWG would be a number with no meaning.
  const currency = items[0]!.currency;
  if (items.some((item) => item.currency !== currency)) {
    return { refused: true, reason: "The run pays in more than one currency; pay one at a time" };
  }

  const totalAmount = sumMoney(items.map((item) => item.netAmount));
  const now = new Date();

  const batch = await prisma.$transaction(async (tx) => {
    const created = await tx.disbursementBatch.create({
      data: {
        companyId,
        payrollRunId: run.id,
        code: generateDisbursementCode(),
        status: "PAID",
        method: "CASH",
        notes: "Cash payout of the first payroll run (guided setup).",
        cashCustodian: custodian.name,
        cashIssuedAt: now,
        totalAmount,
        currency,
        itemCount: items.length,
        createdById: input.actingUserId ?? custodian.id,
        // The second person approves the batch (SU-Gaps #6): the approver of
        // the run cannot be the approver of its payout too.
        approvedById: custodian.id,
        approvedAt: now,
        paidAt: now,
        items: {
          create: items.map((item) => ({
            employeeId: item.employeeId,
            lineItemId: item.id,
            amount: money(item.netAmount),
            paidAmount: money(item.netAmount),
            currency: item.currency,
            exchangeRate: item.exchangeRate,
            baseAmount: money(item.netBaseAmount),
            status: "PAID",
            paidAt: now,
          })),
        },
      },
      select: { id: true, code: true },
    });

    await createApprovalAction(tx, {
      companyId,
      entityType: "DISBURSEMENT_BATCH",
      entityId: created.id,
      action: "APPROVE",
      actedById: custodian.id,
      fromStatus: "DRAFT",
      toStatus: "PAID",
      note: `Cash batch ${created.code} paid out under ${custodian.name}'s custody (guided setup).`,
    });

    return created;
  });

  return {
    refused: false,
    batchId: batch.id,
    code: batch.code,
    totalAmount: Number(totalAmount),
    currency,
    itemCount: items.length,
  };
}

/* ---------------------------------------------------------------------- *
 * Done (SU-Payroll-3) — read from the data, rule 05.
 * ---------------------------------------------------------------------- */

export type PayrollDoneSummary = {
  employees: number;
  approved: number;
  cycle: string | null;
  numbersMissing: number;
  runLabel: string | null;
  paidTotal: number | null;
  paidMethod: string | null;
  payslipsReady: number;
};

/** "Payroll is running" — every line the Done card draws, read from the records. */
export async function payrollDoneSummary(companyId: string): Promise<PayrollDoneSummary> {
  const [company, employees, profiles, latestRun] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { payrollCycle: true } }),
    prisma.employee.findMany({
      where: { companyId, isActive: true },
      select: { taxNumber: true, nssaNumber: true },
    }),
    prisma.compensationProfile.findMany({
      where: { employee: { companyId }, status: "ACTIVE", workflowStatus: "APPROVED" },
      select: { employeeId: true },
    }),
    prisma.payrollRun.findFirst({
      where: { companyId, status: { in: ["APPROVED", "POSTED"] } },
      orderBy: { approvedAt: "desc" },
      select: {
        id: true,
        period: { select: { startDate: true } },
        lineItems: { select: { id: true } },
      },
    }),
  ]);

  const paidBatch = await prisma.disbursementBatch.findFirst({
    where: { companyId, status: "PAID" },
    orderBy: { paidAt: "desc" },
    select: { totalAmount: true, method: true },
  });

  return {
    employees: employees.length,
    approved: new Set(profiles.map((profile) => profile.employeeId)).size,
    cycle: company ? cycleLabel(company.payrollCycle) : null,
    // A missing BP number and a missing NSSA number are two gaps on one row;
    // the card counts the people, not the blanks.
    numbersMissing: employees.filter(
      (employee) => !employee.taxNumber?.trim() || !employee.nssaNumber?.trim(),
    ).length,
    runLabel: latestRun ? periodLabel(new Date(latestRun.period.startDate)) : null,
    paidTotal: paidBatch ? Number(paidBatch.totalAmount) : null,
    paidMethod: paidBatch ? paidBatch.method.toLowerCase() : null,
    payslipsReady: latestRun ? latestRun.lineItems.length : 0,
  };
}