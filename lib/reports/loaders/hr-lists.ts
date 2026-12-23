import { prisma } from "@/lib/prisma";
import { result } from "@/lib/reports/loaders/shared";
import type { ReportContext, ReportLoader, ReportRow } from "@/lib/reports/types";
import { DEFAULT_TIME_ZONE } from "@/lib/workspace/format";

const ZONE = DEFAULT_TIME_ZONE;
const shortDay = (value: Date) =>
  value.toLocaleDateString("en-GB", { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" });
const dayNoYear = (value: Date) =>
  value.toLocaleDateString("en-GB", { timeZone: ZONE, day: "numeric", month: "short" });
const distinct = (values: Array<string | null | undefined>) =>
  [...new Set(values.filter((v): v is string => Boolean(v)))].sort().map((value) => ({ value, label: value }));
const normCur = (raw: string | null | undefined): "USD" | "ZWG" => {
  const c = (raw ?? "USD").trim().toUpperCase();
  return c === "ZWG" || c === "ZIG" ? "ZWG" : "USD";
};
const fmtMoney = (amount: number, currency: "USD" | "ZWG") => {
  const prefix = currency === "ZWG" ? "ZiG " : "US$";
  return `${prefix}${amount.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const fmtSalary = (usd: number, zwg: number) => {
  const parts: string[] = [];
  if (usd > 0) parts.push(fmtMoney(usd, "USD"));
  if (zwg > 0) parts.push(fmtMoney(zwg, "ZWG"));
  return parts.length > 0 ? parts.join(" + ") : "—";
};

const EMP_TYPE: Record<string, string> = {
  FULL_TIME: "Full time",
  PART_TIME: "Part time",
  CONTRACT: "Contract",
  CASUAL: "Casual",
};

const ATT_STATUS: Record<string, string> = {
  PRESENT: "Present",
  LATE: "Late",
  HALF_DAY: "Half day",
  EXCUSED: "Excused",
  ABSENT: "Absent",
};

const LEAVE_STATUS: Record<string, string> = {
  APPROVED: "Approved",
  PENDING: "Pending",
  SUBMITTED: "Submitted",
  DRAFT: "Draft",
  REJECTED: "Rejected",
};

const INCIDENT_STATUS: Record<string, string> = {
  OPEN: "Open",
  UNDER_REVIEW: "Under review",
  IN_PROGRESS: "Under review",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

const PERIOD_STATUS: Record<string, string> = {
  DRAFT: "Open",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  PROCESSING: "Processing",
  CLOSED: "Closed",
};

const RUN_STATUS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Waiting approval",
  APPROVED: "Approved",
  POSTED: "Posted",
  REJECTED: "Rejected",
};

const DISB_STATUS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  PAID: "Paid",
  REJECTED: "Rejected",
};

const titleCase = (raw: string) => raw.charAt(0) + raw.slice(1).toLowerCase().replace(/_/g, " ");

const employees: ReportLoader = {
  load: async (ctx: ReportContext) => {
    const rows = await prisma.employee.findMany({
      where: { companyId: ctx.companyId },
      include: {
        department: { select: { name: true } },
        grade: { select: { name: true } },
        fixedSalary: { select: { monthlyAmount: true, currency: true, isActive: true } },
        compensationProfiles: {
          where: { status: "ACTIVE", workflowStatus: "APPROVED" },
          select: { baseAmount: true, currency: true },
        },
      },
      orderBy: { name: "asc" },
    });

    return result(
      rows.map((emp): ReportRow => {
        let usd = 0;
        let zwg = 0;
        if (emp.compensationProfiles.length > 0) {
          for (const p of emp.compensationProfiles) {
            if (normCur(p.currency) === "ZWG") zwg += Number(p.baseAmount);
            else usd += Number(p.baseAmount);
          }
        } else if (emp.fixedSalary && emp.fixedSalary.isActive) {
          if (normCur(emp.fixedSalary.currency) === "ZWG") zwg += Number(emp.fixedSalary.monthlyAmount);
          else usd += Number(emp.fixedSalary.monthlyAmount);
        }

        const hasSalary = usd > 0 || zwg > 0;
        const hasPayout = Boolean(emp.bankAccountNumber || emp.mobileMoneyNumber);
        const payoutState = !emp.isActive
          ? "Inactive"
          : !hasSalary
            ? "No salary"
            : !hasPayout
              ? "Missing payout"
              : "Ready";

        return {
          id: emp.id,
          employeeId: emp.employeeId,
          name: emp.name,
          jobTitle: emp.jobTitle || titleCase(emp.position),
          department: emp.department?.name ?? null,
          grade: emp.grade?.name ?? null,
          employmentType: EMP_TYPE[emp.employmentType] ?? titleCase(emp.employmentType),
          phone: emp.phone || null,
          hireDate: emp.hireDate ? emp.hireDate.toISOString() : null,
          salaryDisplay: fmtSalary(usd, zwg),
          payoutState,
          activeKey: emp.isActive ? "yes" : "no",
          readyKey: hasSalary && hasPayout ? "yes" : "no",
        };
      }),
    );
  },
  options: async (ctx) => {
    const [depts, grades] = await Promise.all([
      prisma.department.findMany({ where: { companyId: ctx.companyId, isActive: true }, select: { name: true }, orderBy: { name: "asc" } }),
      prisma.jobGrade.findMany({ where: { companyId: ctx.companyId, isActive: true }, select: { name: true }, orderBy: { rank: "asc" } }),
    ]);
    return {
      department: depts.map((d) => ({ value: d.name, label: d.name })),
      grade: grades.map((g) => ({ value: g.name, label: g.name })),
      employment: Object.values(EMP_TYPE).map((label) => ({ value: label, label })),
    };
  },
};

const departments: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.department.findMany({
      where: { companyId: ctx.companyId },
      include: { _count: { select: { employees: true } } },
      orderBy: { name: "asc" },
    });
    return result(
      rows.map((d): ReportRow => ({
        id: d.id,
        code: d.code,
        name: d.name,
        staffCount: d._count.employees,
        staffLabel: `${d._count.employees} staff`,
        state: d.isActive ? "Active" : "Inactive",
        activeKey: d.isActive ? "yes" : "no",
      })),
    );
  },
};

const payGrades: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.jobGrade.findMany({
      where: { companyId: ctx.companyId },
      include: { _count: { select: { employees: true } } },
      orderBy: [{ rank: "asc" }, { name: "asc" }],
    });
    return result(
      rows.map((g): ReportRow => ({
        id: g.id,
        code: g.code,
        name: g.name,
        rank: g.rank,
        staffCount: g._count.employees,
        staffLabel: `${g._count.employees} staff`,
        state: g.isActive ? "Active" : "Inactive",
        activeKey: g.isActive ? "yes" : "no",
      })),
    );
  },
};

const attendance: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.attendance.findMany({
      where: { employee: { companyId: ctx.companyId } },
      include: { employee: { select: { id: true, name: true, employeeId: true } } },
      orderBy: { date: "desc" },
      take: 2000,
    });
    return result(
      rows.map((row): ReportRow => {
        const ot = Number(row.overtime ?? 0);
        return {
          id: row.id,
          date: row.date.toISOString(),
          dateText: shortDay(row.date),
          employee: row.employee.name,
          employeeId: row.employee.employeeId,
          employeeIdKey: row.employee.id,
          shift: titleCase(row.shift),
          status: ATT_STATUS[row.status] ?? titleCase(row.status),
          statusKey: row.status,
          overtime: ot,
          overtimeLabel: ot > 0 ? `${ot}h OT` : "—",
          hasOvertime: ot > 0 ? "yes" : "no",
          notes: row.notes,
        };
      }),
    );
  },
  options: async () => ({
    status: Object.values(ATT_STATUS).map((label) => ({ value: label, label })),
    shift: ["Day", "Night", "Morning", "Afternoon"].map((label) => ({ value: label, label })),
  }),
};

const rosters: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.shiftGroup.findMany({
      where: { companyId: ctx.companyId },
      include: {
        site: { select: { name: true } },
        leader: { select: { name: true } },
        _count: { select: { members: true } },
      },
      orderBy: { name: "asc" },
    });
    return result(
      rows.map((row): ReportRow => ({
        id: row.id,
        code: row.code || "—",
        name: row.name,
        leader: row.leader?.name ?? "Unassigned",
        site: row.site?.name ?? "All sites",
        memberCount: row._count.members,
        memberLabel: `${row._count.members} members`,
        state: row.isActive ? "Active" : "Inactive",
        activeKey: row.isActive ? "yes" : "no",
      })),
    );
  },
  options: async (ctx) => {
    const sites = await prisma.site.findMany({ where: { companyId: ctx.companyId, isActive: true }, select: { name: true } });
    return { site: distinct(sites.map((s) => s.name)) };
  },
};

const leaveRequests: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.leaveRequest.findMany({
      where: { companyId: ctx.companyId },
      include: {
        employee: { select: { id: true, name: true } },
        leaveType: { select: { name: true } },
      },
      orderBy: { startDate: "desc" },
      take: 2000,
    });
    return result(
      rows.map((row): ReportRow => {
        const d = Number(row.workingDays);
        return {
          id: row.id,
          employee: row.employee.name,
          employeeIdKey: row.employee.id,
          leaveType: row.leaveType.name,
          startDate: row.startDate.toISOString(),
          endDate: row.endDate.toISOString(),
          rangeText: `${dayNoYear(row.startDate)} – ${shortDay(row.endDate)}`,
          days: d,
          daysLabel: `${d} ${d === 1 ? "day" : "days"}`,
          status: LEAVE_STATUS[row.status] ?? titleCase(row.status),
          statusKey: row.status,
          reason: row.reason,
        };
      }),
    );
  },
  options: async (ctx) => {
    const types = await prisma.leaveType.findMany({ where: { companyId: ctx.companyId }, select: { name: true } });
    return { leaveType: distinct(types.map((t) => t.name)) };
  },
};

const incidents: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.hrIncident.findMany({
      where: { companyId: ctx.companyId },
      include: { employee: { select: { id: true, name: true } } },
      orderBy: { incidentDate: "desc" },
      take: 2000,
    });
    return result(
      rows.map((row): ReportRow => ({
        id: row.id,
        incidentDate: row.incidentDate.toISOString(),
        dateText: shortDay(row.incidentDate),
        title: row.title,
        employee: row.employee.name,
        employeeIdKey: row.employee.id,
        incidentType: titleCase(row.category),
        severity: titleCase(row.severity),
        status: INCIDENT_STATUS[row.status] ?? titleCase(row.status),
        statusKey: row.status,
      })),
    );
  },
  options: async () => ({
    severity: ["Critical", "High", "Medium", "Low"].map((v) => ({ value: v, label: v })),
  }),
};

const approvals: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.approvalAction.findMany({
      where: { companyId: ctx.companyId },
      include: { actedBy: { select: { name: true } } },
      orderBy: { actedAt: "desc" },
      take: 1000,
    });
    return result(
      rows.map((row): ReportRow => ({
        id: row.id,
        createdAt: row.actedAt.toISOString(),
        dateText: shortDay(row.actedAt),
        targetType: titleCase(row.entityType),
        action: titleCase(row.action),
        actionKey: row.action,
        actor: row.actedBy?.name ?? "System",
        comment: row.note,
      })),
    );
  },
  options: async (ctx) => {
    const rows = await prisma.approvalAction.findMany({
      where: { companyId: ctx.companyId },
      select: { entityType: true },
      distinct: ["entityType"],
    });
    return { targetType: distinct(rows.map((r) => titleCase(r.entityType))) };
  },
};

const payrollPeriods: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.payrollPeriod.findMany({
      where: { companyId: ctx.companyId },
      include: {
        runs: { select: { id: true, status: true } },
      },
      orderBy: { startDate: "desc" },
    });
    return result(
      rows.map((p): ReportRow => {
        const hasLockedRun = p.runs.some((r) => r.status === "SUBMITTED" || r.status === "APPROVED" || r.status === "POSTED");
        const deletable = p.status !== "CLOSED" && !hasLockedRun;
        return {
          id: p.id,
          periodKey: p.periodKey,
          cycle: p.cycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly",
          startDate: p.startDate.toISOString(),
          endDate: p.endDate.toISOString(),
          covers: `${dayNoYear(p.startDate)} – ${shortDay(p.endDate)}`,
          dueDate: p.dueDate ? p.dueDate.toISOString() : null,
          runsCount: p.runs.length,
          runsLabel: `${p.runs.length} ${p.runs.length === 1 ? "run" : "runs"}`,
          status: PERIOD_STATUS[p.status] ?? titleCase(p.status),
          statusKey: p.status,
          deletable: deletable ? "yes" : "no",
          notes: p.notes,
        };
      }),
    );
  },
  options: async () => ({
    cycle: [
      { value: "Monthly", label: "Monthly" },
      { value: "Fortnightly", label: "Fortnightly" },
    ],
  }),
};

const payrollRuns: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.payrollRun.findMany({
      where: { companyId: ctx.companyId },
      include: {
        period: { select: { id: true, periodKey: true } },
        createdBy: { select: { name: true } },
        lineItems: { select: { currency: true, netAmount: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
    return result(
      rows.map((r): ReportRow => {
        let usdNet = 0;
        let zwgNet = 0;
        for (const line of r.lineItems) {
          if (normCur(line.currency) === "ZWG") zwgNet += Number(line.netAmount);
          else usdNet += Number(line.netAmount);
        }
        if (r.lineItems.length === 0) usdNet = Number(r.netTotal);
        return {
          id: r.id,
          runNumber: r.runNumber,
          runLabel: `Run ${r.runNumber} · ${r.period.periodKey}`,
          periodId: r.period.id,
          periodKey: r.period.periodKey,
          staffCount: r.lineItems.length,
          usdNet: Math.round(usdNet * 100) / 100,
          zwgNet: Math.round(zwgNet * 100) / 100,
          netDisplay: fmtSalary(usdNet, zwgNet),
          preparedBy: r.createdBy?.name ?? "System",
          status: RUN_STATUS[r.status] ?? titleCase(r.status),
          statusKey: r.status,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    );
  },
  options: async () => ({
    status: Object.values(RUN_STATUS).map((v) => ({ value: v, label: v })),
  }),
};

const payrollRunLines: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.payrollLineItem.findMany({
      where: { run: { companyId: ctx.companyId } },
      include: {
        employee: { select: { id: true, employeeId: true, name: true } },
        run: { select: { id: true, period: { select: { periodKey: true } } } },
      },
      orderBy: [{ run: { createdAt: "desc" } }, { employee: { name: "asc" } }],
      take: 3000,
    });
    return result(
      rows.map((l): ReportRow => {
        const cur = normCur(l.currency);
        const extras = Number(l.variableAmount) + Number(l.allowancesTotal);
        return {
          id: l.id,
          runId: l.run.id,
          employeeIdKey: l.employee.id,
          employee: l.employee.name,
          employeeId: l.employee.employeeId,
          periodKey: l.run.period.periodKey,
          currency: cur,
          basic: fmtMoney(Number(l.baseAmount), cur),
          extras: extras !== 0 ? fmtMoney(extras, cur) : "—",
          deductions: Number(l.deductionsTotal) > 0 ? `−${fmtMoney(Number(l.deductionsTotal), cur)}` : "—",
          net: fmtMoney(Number(l.netAmount), cur),
        };
      }),
    );
  },
  options: async () => ({
    currency: [
      { value: "USD", label: "USD" },
      { value: "ZWG", label: "ZWG (ZiG)" },
    ],
  }),
};

const payrollRunAdjustments: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.adjustmentEntry.findMany({
      where: { companyId: ctx.companyId, payrollRunId: { not: null } },
      include: { employee: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
    return result(
      rows.map((a): ReportRow => ({
        id: a.id,
        runId: a.payrollRunId ?? "",
        employee: a.employee?.name ?? "Whole run",
        reason: a.reason,
        amountDelta: Number(a.amountDelta),
        amountText: fmtMoney(Number(a.amountDelta), "USD"),
        status: titleCase(a.status),
        createdAt: a.createdAt.toISOString(),
      })),
    );
  },
};

const compensation: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.employee.findMany({
      where: { companyId: ctx.companyId, isActive: true },
      include: {
        department: { select: { name: true } },
        fixedSalary: { select: { monthlyAmount: true, currency: true, isActive: true } },
        compensationProfiles: {
          where: { status: "ACTIVE" },
          select: { id: true, baseAmount: true, currency: true, workflowStatus: true },
        },
      },
      orderBy: { name: "asc" },
    });
    return result(
      rows.map((emp): ReportRow => {
        let usd = 0;
        let zwg = 0;
        let hasPending = false;
        if (emp.compensationProfiles.length > 0) {
          for (const p of emp.compensationProfiles) {
            if (p.workflowStatus !== "APPROVED") hasPending = true;
            if (normCur(p.currency) === "ZWG") zwg += Number(p.baseAmount);
            else usd += Number(p.baseAmount);
          }
        } else if (emp.fixedSalary && emp.fixedSalary.isActive && Number(emp.fixedSalary.monthlyAmount) > 0) {
          if (normCur(emp.fixedSalary.currency) === "ZWG") zwg += Number(emp.fixedSalary.monthlyAmount);
          else usd += Number(emp.fixedSalary.monthlyAmount);
        }
        const hasAny = usd > 0 || zwg > 0;
        const mode = usd > 0 && zwg > 0 ? "Split USD + ZiG" : zwg > 0 ? "ZiG only" : usd > 0 ? "USD only" : "Not set";
        const tabKey = !hasAny ? "UNASSIGNED" : hasPending ? "PENDING" : "ACTIVE";
        const status = !hasAny ? "Not set" : hasPending ? "Pending" : "Active";
        return {
          id: emp.id,
          employeeIdKey: emp.id,
          employeeId: emp.employeeId,
          employee: emp.name,
          department: emp.department?.name ?? null,
          usdAmount: Math.round(usd * 100) / 100,
          zwgAmount: Math.round(zwg * 100) / 100,
          salaryDisplay: fmtSalary(usd, zwg),
          currency: mode,
          status,
          tabKey,
        };
      }),
    );
  },
  options: async (ctx) => {
    const depts = await prisma.department.findMany({ where: { companyId: ctx.companyId, isActive: true }, select: { name: true } });
    return {
      department: depts.map((d) => ({ value: d.name, label: d.name })),
      currency: ["USD only", "ZiG only", "Split USD + ZiG", "Not set"].map((v) => ({ value: v, label: v })),
    };
  },
};

const disbursements: ReportLoader = {
  load: async (ctx) => {
    const rows = await prisma.disbursementBatch.findMany({
      where: { companyId: ctx.companyId },
      include: {
        payrollRun: { select: { id: true, runNumber: true, period: { select: { periodKey: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
    return result(
      rows.map((b): ReportRow => ({
        id: b.id,
        code: b.code,
        runId: b.payrollRun?.id ?? "",
        runLabel: b.payrollRun ? `Run ${b.payrollRun.runNumber} · ${b.payrollRun.period.periodKey}` : "—",
        method: titleCase(b.method),
        custodian: b.cashCustodian,
        itemCount: b.itemCount,
        totalAmount: Number(b.totalAmount),
        totalText: fmtMoney(Number(b.totalAmount), "USD"),
        status: DISB_STATUS[b.status] ?? titleCase(b.status),
        statusKey: b.status,
        createdAt: b.createdAt.toISOString(),
      })),
    );
  },
  options: async () => ({
    method: ["Bank", "Mobile", "Cash"].map((v) => ({ value: v, label: v })),
  }),
};

export const HR_LIST_LOADERS: Record<string, ReportLoader> = {
  "hr-employees": employees,
  "hr-departments": departments,
  "hr-pay-grades": payGrades,
  "hr-attendance": attendance,
  "hr-rosters": rosters,
  "hr-leave-requests": leaveRequests,
  "hr-incidents": incidents,
  "hr-approvals": approvals,
  "payroll-periods": payrollPeriods,
  "payroll-runs": payrollRuns,
  "payroll-run-lines": payrollRunLines,
  "payroll-run-adjustments": payrollRunAdjustments,
  "payroll-compensation": compensation,
  "payroll-disbursements": disbursements,
};
