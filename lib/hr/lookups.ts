import type { PayrollCycle } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { LookupFieldErrors, type LookupGrant, type LookupNoun } from "@/lib/retail/lookups/types";
import { deriveCyclePeriodKey, deriveCycleWindow, startOfDayUtc } from "@/lib/workflow/periods";

/**
 * Workforce (HR) and Payroll searchable autoselect nouns (`auto` fields in
 * SheetForm and DetailsRail) with inline quick-add where appropriate.
 */

const HR_READ_ANY: LookupGrant[] = [
  ["hr.employees", "view"],
  ["hr.payroll", "view"],
  ["hr.attendance", "view"],
  ["hr.leave", "view"],
  ["hr.compensation", "view"],
  ["hr.disbursements", "view"],
];

function slugCode(input: string, maxLen = 12): string {
  const cleaned = input
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, maxLen);
  return cleaned || `CODE${Math.floor(100 + Math.random() * 900)}`;
}

const hrEmployee: LookupNoun = {
  noun: "hr-employee",
  read: [...HR_READ_ANY],
  quick: [],
  async search(ctx, q, context) {
    const excludeId = typeof context.excludeId === "string" ? context.excludeId : undefined;
    const activeOnly = context.includeInactive !== true;
    const employees = await prisma.employee.findMany({
      where: {
        companyId: ctx.companyId,
        ...(activeOnly ? { isActive: true } : {}),
        ...(excludeId ? { id: { not: excludeId } } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { employeeId: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
                { jobTitle: { contains: q, mode: "insensitive" } },
                { department: { name: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        employeeId: true,
        jobTitle: true,
        department: { select: { name: true } },
      },
      orderBy: { name: "asc" },
      take: 30,
    });
    return employees.map((emp) => ({
      id: emp.id,
      label: emp.name,
      sub: [emp.employeeId, emp.jobTitle || emp.department?.name].filter(Boolean).join(" · ") || null,
    }));
  },
};

const hrDepartment: LookupNoun = {
  noun: "hr-department",
  read: [...HR_READ_ANY],
  create: ["hr.employees", "create"],
  quick: [
    { key: "name", label: "Department name", placeholder: "e.g. Engineering" },
    { key: "code", label: "Code (optional)", placeholder: "e.g. ENG" },
  ],
  async search(ctx, q) {
    const rows = await prisma.department.findMany({
      where: {
        companyId: ctx.companyId,
        isActive: true,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: { id: true, name: true, code: true, _count: { select: { employees: true } } },
      orderBy: { name: "asc" },
      take: 30,
    });
    return rows.map((d) => ({
      id: d.id,
      label: d.name,
      sub: `${d.code} · ${d._count.employees} staff`,
    }));
  },
  async add(ctx, fields) {
    const name = (fields.name ?? "").trim();
    if (!name) throw new LookupFieldErrors({ name: "Enter a department name." });
    const code = (fields.code ?? "").trim().toUpperCase() || slugCode(name, 8);
    const exists = await prisma.department.findFirst({
      where: {
        companyId: ctx.companyId,
        OR: [{ code }, { name: { equals: name, mode: "insensitive" } }],
      },
      select: { id: true, name: true, code: true },
    });
    if (exists) {
      throw new LookupFieldErrors({
        name: `There is already a department called ${exists.name} (${exists.code}).`,
      });
    }
    const created = await prisma.department.create({
      data: { companyId: ctx.companyId, name, code, isActive: true },
      select: { id: true, name: true, code: true },
    });
    return { id: created.id, label: created.name, sub: created.code };
  },
};

const hrJobGrade: LookupNoun = {
  noun: "hr-job-grade",
  read: [...HR_READ_ANY],
  create: ["hr.employees", "create"],
  quick: [
    { key: "name", label: "Pay grade name", placeholder: "e.g. Senior Engineer" },
    { key: "code", label: "Code (optional)", placeholder: "e.g. G4" },
    { key: "rank", label: "Rank (number)", placeholder: "e.g. 4", value: "1" },
  ],
  async search(ctx, q) {
    const rows = await prisma.jobGrade.findMany({
      where: {
        companyId: ctx.companyId,
        isActive: true,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: { id: true, name: true, code: true, rank: true },
      orderBy: [{ rank: "asc" }, { name: "asc" }],
      take: 30,
    });
    return rows.map((g) => ({
      id: g.id,
      label: g.name,
      sub: `${g.code} · Rank ${g.rank}`,
    }));
  },
  async add(ctx, fields) {
    const name = (fields.name ?? "").trim();
    if (!name) throw new LookupFieldErrors({ name: "Enter a pay grade name." });
    const code = (fields.code ?? "").trim().toUpperCase() || slugCode(name, 8);
    const rank = Math.max(0, Math.round(Number(fields.rank) || 1));
    const exists = await prisma.jobGrade.findFirst({
      where: { companyId: ctx.companyId, code },
      select: { id: true, name: true, code: true },
    });
    if (exists) {
      throw new LookupFieldErrors({ code: `Pay grade code ${exists.code} is already used by ${exists.name}.` });
    }
    const created = await prisma.jobGrade.create({
      data: { companyId: ctx.companyId, name, code, rank, isActive: true },
      select: { id: true, name: true, code: true, rank: true },
    });
    return { id: created.id, label: created.name, sub: `${created.code} · Rank ${created.rank}` };
  },
};

const hrCompTemplate: LookupNoun = {
  noun: "hr-comp-template",
  read: [...HR_READ_ANY],
  create: ["hr.compensation", "create"],
  quick: [
    { key: "name", label: "Template name", placeholder: "e.g. Standard Full-Time" },
    { key: "baseAmount", label: "Monthly base pay", placeholder: "e.g. 1200" },
    { key: "currency", label: "Currency (USD or ZWG)", placeholder: "USD", value: "USD" },
  ],
  async search(ctx, q) {
    const rows = await prisma.compensationTemplate.findMany({
      where: {
        companyId: ctx.companyId,
        isActive: true,
        ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
      },
      select: { id: true, name: true, baseAmount: true, currency: true, employmentType: true },
      orderBy: { name: "asc" },
      take: 30,
    });
    return rows.map((t) => ({
      id: t.id,
      label: t.name,
      sub: `${t.currency} ${Number(t.baseAmount).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / mo`,
      price: String(t.baseAmount),
    }));
  },
  async add(ctx, fields) {
    const name = (fields.name ?? "").trim();
    if (!name) throw new LookupFieldErrors({ name: "Enter a template name." });
    const baseAmount = Number(fields.baseAmount);
    if (!Number.isFinite(baseAmount) || baseAmount < 0) {
      throw new LookupFieldErrors({ baseAmount: "Enter a valid monthly amount." });
    }
    const rawCur = (fields.currency ?? "USD").trim().toUpperCase();
    const currency = rawCur === "ZIG" || rawCur === "ZWG" ? "ZWG" : "USD";
    const created = await prisma.compensationTemplate.create({
      data: {
        companyId: ctx.companyId,
        name,
        employmentType: "FULL_TIME",
        baseAmount,
        currency,
        isActive: true,
        createdById: ctx.userId,
      },
      select: { id: true, name: true, baseAmount: true, currency: true },
    });
    return {
      id: created.id,
      label: created.name,
      sub: `${created.currency} ${Number(created.baseAmount).toFixed(2)} / mo`,
      price: String(created.baseAmount),
    };
  },
};

const hrLeaveType: LookupNoun = {
  noun: "hr-leave-type",
  read: [...HR_READ_ANY],
  create: ["hr.leave", "create"],
  quick: [
    { key: "name", label: "Leave type name", placeholder: "e.g. Study leave" },
    { key: "code", label: "Code (optional)", placeholder: "e.g. STUDY" },
    { key: "defaultEntitlement", label: "Days per year", placeholder: "e.g. 5", value: "5" },
  ],
  async search(ctx, q) {
    const rows = await prisma.leaveType.findMany({
      where: {
        companyId: ctx.companyId,
        isActive: true,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: { id: true, name: true, code: true, defaultEntitlement: true, isPaid: true },
      orderBy: { name: "asc" },
      take: 30,
    });
    return rows.map((t) => ({
      id: t.id,
      label: t.name,
      sub: `${t.code} · ${t.isPaid ? "Paid" : "Unpaid"} · ${Number(t.defaultEntitlement)} d/yr`,
    }));
  },
  async add(ctx, fields) {
    const name = (fields.name ?? "").trim();
    if (!name) throw new LookupFieldErrors({ name: "Enter a leave type name." });
    const code = (fields.code ?? "").trim().toUpperCase() || slugCode(name, 12);
    const days = Math.max(0, Number(fields.defaultEntitlement) || 0);
    const created = await prisma.leaveType.create({
      data: {
        companyId: ctx.companyId,
        name,
        code,
        defaultEntitlement: days,
        effectiveFrom: new Date(),
        isPaid: true,
        isActive: true,
      },
      select: { id: true, name: true, code: true, defaultEntitlement: true },
    });
    return {
      id: created.id,
      label: created.name,
      sub: `${created.code} · ${Number(created.defaultEntitlement)} d/yr`,
    };
  },
};

const hrPayrollPeriod: LookupNoun = {
  noun: "hr-payroll-period",
  read: [["hr.payroll", "view"], ["hr.disbursements", "view"]],
  create: ["hr.payroll", "create"],
  quick: [
    {
      key: "periodKey",
      label: "Period (YYYY-MM)",
      placeholder: "e.g. 2026-12",
      value: new Date().toISOString().slice(0, 7),
    },
  ],
  async search(ctx, q, context) {
    const openOnly = context.openOnly === true;
    const rows = await prisma.payrollPeriod.findMany({
      where: {
        companyId: ctx.companyId,
        ...(openOnly ? { status: { not: "CLOSED" } } : {}),
        ...(q
          ? {
              OR: [
                { periodKey: { contains: q, mode: "insensitive" } },
                { notes: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: { id: true, periodKey: true, cycle: true, status: true, startDate: true, endDate: true },
      orderBy: { startDate: "desc" },
      take: 30,
    });
    return rows.map((p) => ({
      id: p.id,
      label: p.periodKey,
      sub: `${p.cycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly"} · ${p.status.toLowerCase()}`,
    }));
  },
  async add(ctx, fields) {
    const rawKey = (fields.periodKey ?? "").trim();
    if (!/^\d{4}-\d{2}(-H[12])?$/.test(rawKey)) {
      throw new LookupFieldErrors({ periodKey: "Use YYYY-MM (or YYYY-MM-H1 / H2 for fortnightly)." });
    }
    const cycle: PayrollCycle = rawKey.includes("-H") ? "FORTNIGHTLY" : "MONTHLY";
    const anchor = rawKey.endsWith("-H2")
      ? new Date(`${rawKey.replace(/-H2$/, "")}-16T00:00:00.000Z`)
      : new Date(`${rawKey.replace(/-H1$/, "")}-01T00:00:00.000Z`);
    const window = deriveCycleWindow(startOfDayUtc(anchor), cycle);
    const periodKey = deriveCyclePeriodKey(window.startDate, cycle);
    const existing = await prisma.payrollPeriod.findFirst({
      where: { companyId: ctx.companyId, periodKey },
      select: { id: true, periodKey: true, cycle: true, status: true },
    });
    if (existing) {
      return {
        id: existing.id,
        label: existing.periodKey,
        sub: `${existing.cycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly"} · ${existing.status.toLowerCase()}`,
      };
    }
    const created = await prisma.payrollPeriod.create({
      data: {
        companyId: ctx.companyId,
        periodKey,
        cycle,
        startDate: window.startDate,
        endDate: window.endDate,
        dueDate: window.endDate,
        isAutoGenerated: false,
        periodPurpose: "STANDARD",
        createdById: ctx.userId,
      },
      select: { id: true, periodKey: true, cycle: true, status: true },
    });
    return {
      id: created.id,
      label: created.periodKey,
      sub: `${created.cycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly"} · open`,
    };
  },
};

const hrPayrollRun: LookupNoun = {
  noun: "hr-payroll-run",
  read: [["hr.payroll", "view"], ["hr.disbursements", "view"]],
  quick: [],
  async search(ctx, q, context) {
    const statusFilter = typeof context.status === "string" ? context.status : undefined;
    const rows = await prisma.payrollRun.findMany({
      where: {
        companyId: ctx.companyId,
        ...(statusFilter ? { status: statusFilter as "APPROVED" | "DRAFT" | "SUBMITTED" | "POSTED" } : {}),
        ...(q
          ? {
              OR: [
                { period: { periodKey: { contains: q, mode: "insensitive" } } },
                { notes: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        runNumber: true,
        status: true,
        netTotal: true,
        period: { select: { periodKey: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    return rows.map((r) => ({
      id: r.id,
      label: `Run ${r.runNumber} · ${r.period.periodKey}`,
      sub: `${r.status.toLowerCase()} · US$${Number(r.netTotal).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    }));
  },
};

const hrSite: LookupNoun = {
  noun: "hr-site",
  read: [...HR_READ_ANY],
  quick: [],
  async search(ctx, q) {
    const rows = await prisma.site.findMany({
      where: {
        companyId: ctx.companyId,
        isActive: true,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: { id: true, name: true, code: true, location: true },
      orderBy: { name: "asc" },
      take: 30,
    });
    return rows.map((s) => ({
      id: s.id,
      label: s.name,
      sub: [s.code, s.location].filter(Boolean).join(" · ") || null,
    }));
  },
};

export const HR_LOOKUPS: readonly LookupNoun[] = [
  hrEmployee,
  hrDepartment,
  hrJobGrade,
  hrCompTemplate,
  hrLeaveType,
  hrPayrollPeriod,
  hrPayrollRun,
  hrSite,
];
