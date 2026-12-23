import { fetchJson } from "@/lib/api-client";
import type { PickedOption, SheetKind } from "@/lib/workspace/sheet-kind";

/**
 * Workforce (HR) and Payroll SheetForm kinds (00-foundations 5.7):
 * Every form uses sensible defaults and searchable `auto` LookupFields with
 * inline "+ Add new <noun>" quick-create.
 */

const INVALIDATE_HR = [["list"], ["reports"], ["employees"], ["employee"], ["payroll"]];
const INVALIDATE_PAYROLL = [["list"], ["reports"], ["payroll"], ["payroll-periods"], ["payroll-runs"], ["payroll-run"], ["disbursement-batches"]];

const todayIso = () => new Date().toISOString().slice(0, 10);
const currentMonthKey = () => new Date().toISOString().slice(0, 7);
const pickedId = (v: unknown): string | null =>
  v && typeof v === "object" && "id" in v ? String((v as PickedOption).id) : null;
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number => {
  const n = Number(typeof v === "string" ? v.replace(/,/g, "").trim() : v);
  return Number.isFinite(n) ? n : 0;
};

const EMP_TYPE_TO_KEY: Record<string, string> = {
  "Full time": "FULL_TIME",
  "Part time": "PART_TIME",
  Contract: "CONTRACT",
  Casual: "CASUAL",
};
const KEY_TO_EMP_TYPE: Record<string, string> = {
  FULL_TIME: "Full time",
  PART_TIME: "Part time",
  CONTRACT: "Contract",
  CASUAL: "Casual",
};

const TAX_STATUS_TO_KEY: Record<string, string> = {
  "Standard PAYE": "STANDARD",
  "Tax exempt": "EXEMPT",
  Contractor: "CONTRACTOR",
};
const KEY_TO_TAX_STATUS: Record<string, string> = {
  STANDARD: "Standard PAYE",
  EXEMPT: "Tax exempt",
  CONTRACTOR: "Contractor",
};

const PAYOUT_METHOD_OPTIONS = ["Bank transfer", "Mobile money", "Cash"];

/* ──────────────────────────────────────────────────────────────────────────
   1. Add / Edit Employee (`hr-employee`)
   ────────────────────────────────────────────────────────────────────────── */

const hrEmployee: SheetKind = {
  title: (ctx) => (ctx.id ? "Edit employee" : "Add employee"),
  sub: "Identity, team placement, salary, and payout details. Leave Employee ID empty to auto-generate.",
  wide: true,
  cur: "US$",
  load: async (ctx) => {
    if (!ctx.id) {
      return {
        _editing: false,
        name: "",
        employeeId: "",
        phone: "",
        email: "",
        nationalIdNumber: "",
        dateOfBirth: null,
        villageOfOrigin: "",
        nextOfKinName: "",
        nextOfKinPhone: "",
        jobTitle: "",
        department: null,
        grade: null,
        supervisor: null,
        employmentType: "Full time",
        hireDate: todayIso(),
        salaryMode: "USD only",
        usdSalary: "",
        zwgSalary: "",
        payoutMethod: "Mobile money",
        bankName: "",
        bankAccountNumber: "",
        bankBranchCode: "",
        mobileMoneyProvider: "EcoCash",
        mobileMoneyNumber: "",
        taxNumber: "",
        nssaNumber: "",
        taxStatus: "Standard PAYE",
        hasDisability: false,
      };
    }
    const emp = await fetchJson<{
      id: string;
      name: string;
      employeeId: string;
      phone: string | null;
      user?: { email: string } | null;
      nationalIdNumber: string | null;
      dateOfBirth: string | null;
      villageOfOrigin: string | null;
      nextOfKinName: string | null;
      nextOfKinPhone: string | null;
      jobTitle: string | null;
      department: { id: string; name: string; code: string } | null;
      grade: { id: string; name: string; code: string } | null;
      supervisor: { id: string; name: string; employeeId: string } | null;
      employmentType: string;
      hireDate: string | null;
      bankName: string | null;
      bankAccountNumber: string | null;
      bankBranchCode: string | null;
      mobileMoneyProvider: string | null;
      mobileMoneyNumber: string | null;
      taxNumber: string | null;
      nssaNumber: string | null;
      taxStatus: string;
      hasDisability: boolean;
      fixedSalary: { monthlyAmount: number; currency: string; isActive: boolean } | null;
      compensationProfiles?: Array<{ baseAmount: number | string; currency: string; status: string; workflowStatus: string }>;
    }>(`/api/employees/${ctx.id}`);

    let usd = 0;
    let zwg = 0;
    const activeProfiles = (emp.compensationProfiles ?? []).filter((p) => p.status === "ACTIVE" && p.workflowStatus === "APPROVED");
    if (activeProfiles.length > 0) {
      for (const p of activeProfiles) {
        const cur = (p.currency || "USD").toUpperCase();
        if (cur === "ZWG" || cur === "ZIG") zwg += Number(p.baseAmount);
        else usd += Number(p.baseAmount);
      }
    } else if (emp.fixedSalary?.isActive) {
      const cur = (emp.fixedSalary.currency || "USD").toUpperCase();
      if (cur === "ZWG" || cur === "ZIG") zwg = Number(emp.fixedSalary.monthlyAmount);
      else usd = Number(emp.fixedSalary.monthlyAmount);
    }

    const salaryMode = usd > 0 && zwg > 0 ? "Split USD + ZiG" : zwg > 0 ? "ZiG only" : "USD only";
    const payoutMethod = emp.bankAccountNumber ? "Bank transfer" : emp.mobileMoneyNumber ? "Mobile money" : "Cash";

    return {
      _editing: true,
      name: emp.name ?? "",
      employeeId: emp.employeeId ?? "",
      phone: emp.phone ?? "",
      email: emp.user?.email ?? "",
      nationalIdNumber: emp.nationalIdNumber ?? "",
      dateOfBirth: emp.dateOfBirth ? emp.dateOfBirth.slice(0, 10) : null,
      villageOfOrigin: emp.villageOfOrigin ?? "",
      nextOfKinName: emp.nextOfKinName ?? "",
      nextOfKinPhone: emp.nextOfKinPhone ?? "",
      jobTitle: emp.jobTitle ?? "",
      department: emp.department ? { id: emp.department.id, label: emp.department.name, sub: emp.department.code } : null,
      grade: emp.grade ? { id: emp.grade.id, label: emp.grade.name, sub: emp.grade.code } : null,
      supervisor: emp.supervisor ? { id: emp.supervisor.id, label: emp.supervisor.name, sub: emp.supervisor.employeeId } : null,
      employmentType: KEY_TO_EMP_TYPE[emp.employmentType] ?? "Full time",
      hireDate: emp.hireDate ? emp.hireDate.slice(0, 10) : todayIso(),
      salaryMode,
      usdSalary: usd > 0 ? String(usd) : "",
      zwgSalary: zwg > 0 ? String(zwg) : "",
      payoutMethod,
      bankName: emp.bankName ?? "",
      bankAccountNumber: emp.bankAccountNumber ?? "",
      bankBranchCode: emp.bankBranchCode ?? "",
      mobileMoneyProvider: emp.mobileMoneyProvider || "EcoCash",
      mobileMoneyNumber: emp.mobileMoneyNumber ?? "",
      taxNumber: emp.taxNumber ?? "",
      nssaNumber: emp.nssaNumber ?? "",
      taxStatus: KEY_TO_TAX_STATUS[emp.taxStatus] ?? "Standard PAYE",
      hasDisability: Boolean(emp.hasDisability),
    };
  },
  sections: [
    {
      title: "Personal & contact",
      fields: [
        { id: "name", t: "text", l: "Full name", needed: "Enter the employee's full name.", p: "e.g. Tatenda Chinyamakobvu" },
        { id: "employeeId", t: "text", l: "Employee ID", half: true, mono: true, upper: true, opt: true, p: "Auto-generated if blank", readWhen: (v) => Boolean(v._editing) },
        { id: "phone", t: "text", l: "Phone number", half: true, mono: true, needed: "Enter a phone number.", p: "e.g. 0772 123 456" },
        { id: "nationalIdNumber", t: "text", l: "National ID", half: true, mono: true, opt: true, p: "e.g. 63-123456A63" },
        { id: "dateOfBirth", t: "date", l: "Date of birth", half: true, opt: true, clearable: true },
        { id: "nextOfKinName", t: "text", l: "Next of kin", half: true, opt: true, p: "Full name" },
        { id: "nextOfKinPhone", t: "text", l: "Next of kin phone", half: true, mono: true, opt: true },
        { id: "villageOfOrigin", t: "text", l: "Residential address / town", opt: true, p: "e.g. Harare" },
      ],
    },
    {
      title: "Role & placement",
      fields: [
        { id: "jobTitle", t: "text", l: "Job title", opt: true, p: "e.g. Software Engineer" },
        { id: "department", t: "auto", l: "Department", noun: "hr-department", half: true, opt: true, p: "Search or add department…" },
        { id: "grade", t: "auto", l: "Pay grade", noun: "hr-job-grade", half: true, opt: true, p: "Search or add pay grade…" },
        { id: "supervisor", t: "auto", l: "Reports to (Supervisor)", noun: "hr-employee", half: true, opt: true, p: "Search staff…" },
        { id: "hireDate", t: "date", l: "Hire date", half: true, opt: true },
        { id: "employmentType", t: "seg", l: "Employment type", o: ["Full time", "Part time", "Contract", "Casual"] },
      ],
    },
    {
      title: "Monthly base pay (USD & ZiG)",
      fields: [
        { id: "salaryMode", t: "seg", l: "Pay currency", o: ["USD only", "ZiG only", "Split USD + ZiG"] },
        { id: "usdSalary", t: "money", l: "USD monthly base", cur: "US$", half: true, opt: true, p: "0.00", show: (v) => v.salaryMode !== "ZiG only" },
        { id: "zwgSalary", t: "money", l: "ZiG (ZWG) monthly base", cur: "ZiG", half: true, opt: true, p: "0.00", show: (v) => v.salaryMode !== "USD only" },
      ],
    },
    {
      title: "Payout & statutory",
      fields: [
        { id: "payoutMethod", t: "seg", l: "Disbursement method", o: PAYOUT_METHOD_OPTIONS },
        { id: "bankName", t: "text", l: "Bank name", half: true, opt: true, p: "e.g. FBC, CBZ, Stanbic", show: (v) => v.payoutMethod === "Bank transfer" },
        { id: "bankAccountNumber", t: "text", l: "Account number", half: true, mono: true, opt: true, show: (v) => v.payoutMethod === "Bank transfer" },
        { id: "bankBranchCode", t: "text", l: "Branch code", half: true, mono: true, opt: true, show: (v) => v.payoutMethod === "Bank transfer" },
        { id: "mobileMoneyProvider", t: "text", l: "Provider", half: true, opt: true, o: ["EcoCash", "OneMoney", "InnBucks", "Omari"], show: (v) => v.payoutMethod === "Mobile money" },
        { id: "mobileMoneyNumber", t: "text", l: "Mobile money number", half: true, mono: true, opt: true, p: "e.g. 0772 123 456", show: (v) => v.payoutMethod === "Mobile money" },
        { id: "taxNumber", t: "text", l: "ZIMRA BP / Tax no.", half: true, mono: true, opt: true },
        { id: "nssaNumber", t: "text", l: "NSSA social security no.", half: true, mono: true, opt: true },
        { id: "taxStatus", t: "text", l: "Tax status", half: true, o: ["Standard PAYE", "Tax exempt", "Contractor"] },
        { id: "hasDisability", t: "toggle", l: "Eligible for disability tax credit", half: true, opt: true },
      ],
    },
  ],
  note: (v) => (v._editing ? "Updates apply to upcoming payroll runs." : "Defaults to active and ready for the next pay run."),
  primary: (v) => (v._editing ? "Save changes" : "Add employee"),
  done: (_res, v) => (v._editing ? `${str(v.name)} updated.` : `${str(v.name)} added to Workforce.`),
  open: (res, v) => {
    if (v._editing) return null;
    const id = (res as { id?: string } | null)?.id;
    return id ? `/people/${id}` : null;
  },
  submit: (v, ctx) => {
    const salaries: Array<{ currency: "USD" | "ZWG"; monthlyAmount: number }> = [];
    if (v.salaryMode !== "ZiG only" && num(v.usdSalary) > 0) {
      salaries.push({ currency: "USD", monthlyAmount: num(v.usdSalary) });
    }
    if (v.salaryMode !== "USD only" && num(v.zwgSalary) > 0) {
      salaries.push({ currency: "ZWG", monthlyAmount: num(v.zwgSalary) });
    }
    const body = {
      name: str(v.name),
      ...(str(v.employeeId) ? { employeeId: str(v.employeeId) } : {}),
      phone: str(v.phone),
      nationalIdNumber: str(v.nationalIdNumber) || null,
      dateOfBirth: v.dateOfBirth || null,
      villageOfOrigin: str(v.villageOfOrigin) || "Unspecified",
      nextOfKinName: str(v.nextOfKinName) || "Not provided",
      nextOfKinPhone: str(v.nextOfKinPhone) || str(v.phone),
      passportPhotoUrl: "",
      jobTitle: str(v.jobTitle) || null,
      position: "GENERAL",
      departmentId: pickedId(v.department),
      gradeId: pickedId(v.grade),
      supervisorId: pickedId(v.supervisor),
      employmentType: EMP_TYPE_TO_KEY[str(v.employmentType)] ?? "FULL_TIME",
      hireDate: v.hireDate || todayIso(),
      defaultCurrency: v.salaryMode === "ZiG only" ? "ZWG" : "USD",
      bankName: v.payoutMethod === "Bank transfer" ? str(v.bankName) || null : null,
      bankAccountNumber: v.payoutMethod === "Bank transfer" ? str(v.bankAccountNumber) || null : null,
      bankBranchCode: v.payoutMethod === "Bank transfer" ? str(v.bankBranchCode) || null : null,
      mobileMoneyProvider: v.payoutMethod === "Mobile money" ? str(v.mobileMoneyProvider) || "EcoCash" : null,
      mobileMoneyNumber: v.payoutMethod === "Mobile money" ? str(v.mobileMoneyNumber) || null : null,
      taxNumber: str(v.taxNumber) || null,
      nssaNumber: str(v.nssaNumber) || null,
      taxStatus: TAX_STATUS_TO_KEY[str(v.taxStatus)] ?? "STANDARD",
      hasDisability: Boolean(v.hasDisability),
      ...(salaries.length > 0 ? { salaries, monthlySalary: salaries[0]!.monthlyAmount, salaryCurrency: salaries[0]!.currency } : {}),
    };
    return ctx.id
      ? { method: "PATCH", url: `/api/employees/${ctx.id}`, body }
      : { method: "POST", url: "/api/employees", body };
  },
  invalidate: INVALIDATE_HR,
  requires: [["hr.employees", "create"], ["hr.employees", "update"]],
};

/* ──────────────────────────────────────────────────────────────────────────
   2. Set / Adjust Salary (`hr-compensation`)
   ────────────────────────────────────────────────────────────────────────── */

const hrCompensation: SheetKind = {
  title: "Set or adjust salary",
  sub: "Configure USD, ZiG (ZWG), or Split USD + ZiG monthly pay. Changes apply on the next calculated run.",
  cur: "US$",
  load: async (ctx) => {
    const empId = ctx.id ?? ctx.params.get("employee");
    let employee: PickedOption | null = null;
    let usd = 0;
    let zwg = 0;
    if (empId) {
      const emp = await fetchJson<{
        id: string;
        name: string;
        employeeId: string;
        fixedSalary: { monthlyAmount: number; currency: string; isActive: boolean } | null;
        compensationProfiles?: Array<{ baseAmount: number | string; currency: string; status: string; workflowStatus: string }>;
      }>(`/api/employees/${empId}`);
      employee = { id: emp.id, label: emp.name, sub: emp.employeeId };
      const active = (emp.compensationProfiles ?? []).filter((p) => p.status === "ACTIVE" && p.workflowStatus === "APPROVED");
      if (active.length > 0) {
        for (const p of active) {
          const c = (p.currency || "USD").toUpperCase();
          if (c === "ZWG" || c === "ZIG") zwg += Number(p.baseAmount);
          else usd += Number(p.baseAmount);
        }
      } else if (emp.fixedSalary?.isActive) {
        const c = (emp.fixedSalary.currency || "USD").toUpperCase();
        if (c === "ZWG" || c === "ZIG") zwg = Number(emp.fixedSalary.monthlyAmount);
        else usd = Number(emp.fixedSalary.monthlyAmount);
      }
    }
    const mode = usd > 0 && zwg > 0 ? "Split USD + ZiG" : zwg > 0 ? "ZiG only" : "USD only";
    return {
      employee,
      template: null,
      mode,
      usdAmount: usd > 0 ? String(usd) : "",
      zwgAmount: zwg > 0 ? String(zwg) : "",
    };
  },
  sections: [
    {
      fields: [
        { id: "employee", t: "auto", l: "Employee", noun: "hr-employee", needed: "Select an employee.", p: "Search by name or ID…" },
        {
          id: "template",
          t: "auto",
          l: "Apply pay template (optional)",
          noun: "hr-comp-template",
          opt: true,
          p: "Search templates…",
          follow: async (picked) => {
            const opt = picked as PickedOption | null;
            if (!opt?.price) return null;
            const isZwg = (opt.sub ?? "").toUpperCase().startsWith("ZWG");
            return isZwg
              ? { mode: "ZiG only", zwgAmount: opt.price }
              : { mode: "USD only", usdAmount: opt.price };
          },
        },
        { id: "mode", t: "seg", l: "Currency split", o: ["USD only", "ZiG only", "Split USD + ZiG"] },
        { id: "usdAmount", t: "money", l: "USD monthly base", cur: "US$", half: true, opt: true, p: "0.00", show: (v) => v.mode !== "ZiG only" },
        { id: "zwgAmount", t: "money", l: "ZiG (ZWG) monthly base", cur: "ZiG", half: true, opt: true, p: "0.00", show: (v) => v.mode !== "USD only" },
      ],
    },
  ],
  note: "NSSA ceiling is shared once across currencies; PAYE uses each currency's statutory table.",
  primary: "Save salary",
  done: "Salary saved.",
  submit: (v) => {
    const empId = pickedId(v.employee);
    if (!empId) return null;
    const salaries: Array<{ currency: "USD" | "ZWG"; monthlyAmount: number }> = [];
    if (v.mode !== "ZiG only" && num(v.usdAmount) > 0) salaries.push({ currency: "USD", monthlyAmount: num(v.usdAmount) });
    if (v.mode !== "USD only" && num(v.zwgAmount) > 0) salaries.push({ currency: "ZWG", monthlyAmount: num(v.zwgAmount) });
    return {
      method: "PATCH",
      url: `/api/employees/${empId}`,
      body: {
        salaries,
        defaultCurrency: v.mode === "ZiG only" ? "ZWG" : "USD",
      },
    };
  },
  invalidate: [...INVALIDATE_HR, ...INVALIDATE_PAYROLL],
  requires: [["hr.compensation", "create"], ["hr.compensation", "update"]],
};

/* ──────────────────────────────────────────────────────────────────────────
   3. Department (`hr-department`) & Pay Grade (`hr-pay-grade`)
   ────────────────────────────────────────────────────────────────────────── */

const hrDepartment: SheetKind = {
  title: (ctx) => (ctx.id ? "Edit department" : "New department"),
  sub: "Organise staff by team for approvals, rosters, and cost reporting.",
  cur: "US$",
  load: async (ctx) => {
    if (!ctx.id) return { name: "", code: "", isActive: true };
    const row = await fetchJson<{ name: string; code: string; isActive: boolean }>(`/api/hr/departments/${ctx.id}`);
    return { name: row.name, code: row.code, isActive: row.isActive };
  },
  sections: [
    {
      fields: [
        { id: "name", t: "text", l: "Department name", needed: "Enter a name.", p: "e.g. Engineering, Operations" },
        { id: "code", t: "text", l: "Code", mono: true, upper: true, opt: true, p: "Auto-generated if blank" },
        { id: "isActive", t: "toggle", l: "Active", v: true, opt: true },
      ],
    },
  ],
  note: "Staff can be filtered and grouped by department across Workforce and Payroll.",
  primary: (v) => (v.name ? "Save department" : "Create department"),
  done: "Department saved.",
  submit: (v, ctx) => {
    const body = { name: str(v.name), code: str(v.code) || undefined, isActive: Boolean(v.isActive ?? true) };
    return ctx.id
      ? { method: "PATCH", url: `/api/hr/departments/${ctx.id}`, body }
      : { method: "POST", url: "/api/hr/departments", body };
  },
  invalidate: [...INVALIDATE_HR, ["departments"], ["lookup", "hr-department"]],
  requires: [["hr.employees", "create"], ["hr.employees", "update"]],
};

const hrPayGrade: SheetKind = {
  title: (ctx) => (ctx.id ? "Edit pay grade" : "New pay grade"),
  sub: "Rank and code roles consistently across your workforce.",
  cur: "US$",
  load: async (ctx) => {
    if (!ctx.id) return { name: "", code: "", rank: "1", isActive: true };
    const row = await fetchJson<{ name: string; code: string; rank: number; isActive: boolean }>(`/api/hr/job-grades/${ctx.id}`);
    return { name: row.name, code: row.code, rank: String(row.rank), isActive: row.isActive };
  },
  sections: [
    {
      fields: [
        { id: "name", t: "text", l: "Pay grade name", needed: "Enter a pay grade name.", p: "e.g. Grade 4 — Senior" },
        { id: "code", t: "text", l: "Code", half: true, mono: true, upper: true, opt: true, p: "e.g. G4" },
        { id: "rank", t: "text", l: "Rank", half: true, mono: true, inputMode: "numeric", v: "1", needed: "Enter a rank number." },
        { id: "isActive", t: "toggle", l: "Active", v: true, opt: true },
      ],
    },
  ],
  note: "Lower rank numbers sort first in pickers and pay reports.",
  primary: "Save pay grade",
  done: "Pay grade saved.",
  submit: (v, ctx) => {
    const body = { name: str(v.name), code: str(v.code) || undefined, rank: Math.max(0, Math.round(num(v.rank) || 1)), isActive: Boolean(v.isActive ?? true) };
    return ctx.id
      ? { method: "PATCH", url: `/api/hr/job-grades/${ctx.id}`, body }
      : { method: "POST", url: "/api/hr/job-grades", body };
  },
  invalidate: [...INVALIDATE_HR, ["job-grades"], ["lookup", "hr-job-grade"]],
  requires: [["hr.employees", "create"], ["hr.employees", "update"]],
};

/* ──────────────────────────────────────────────────────────────────────────
   4. Payroll Period (`payroll-period`) & Pay People / Run Payroll (`payroll-run-new`)
   ────────────────────────────────────────────────────────────────────────── */

const payrollPeriod: SheetKind = {
  title: "New payroll period",
  sub: "Create a monthly or fortnightly period. Start, end, and payday dates are calculated automatically.",
  cur: "US$",
  sections: [
    {
      fields: [
        { id: "cycle", t: "seg", l: "Cycle", o: ["Monthly", "Fortnightly"], v: "Monthly" },
        { id: "periodKey", t: "text", l: "Period key", mono: true, v: () => currentMonthKey(), needed: "Use YYYY-MM (or YYYY-MM-H1 / H2).", p: "2026-12" },
        { id: "notes", t: "area", l: "Notes", opt: true, rows: 2, p: "Optional label e.g. December bonus cycle" },
      ],
    },
  ],
  note: "Open periods without submitted or approved runs can be deleted cleanly at any time.",
  primary: "Create period",
  done: "Payroll period created.",
  open: (res) => {
    const id = (res as { id?: string } | null)?.id;
    return id ? `/payroll/periods/${id}` : null;
  },
  submit: (v) => ({
    method: "POST",
    url: "/api/payroll/periods",
    body: {
      periodKey: str(v.periodKey),
      cycle: v.cycle === "Fortnightly" ? "FORTNIGHTLY" : "MONTHLY",
      notes: str(v.notes) || undefined,
    },
  }),
  invalidate: INVALIDATE_PAYROLL,
  requires: [["hr.payroll", "create"]],
};

const payrollRunNew: SheetKind = {
  title: "Pay people for this month",
  sub: "Select an open period to calculate gross pay, ZIMRA PAYE, AIDS levy, NSSA, and net pay in USD and ZiG.",
  cur: "US$",
  load: async (ctx) => {
    const requestedPeriodId = ctx.params.get("period");
    const [overview, periodsResp] = await Promise.all([
      fetchJson<{
        activePeriod: { id: string; periodKey: string; cycle: string } | null;
        activeStaffCount: number;
        projected: { usd: number; zwg: number };
        needs: { missingSalaryCount: number; missingPayoutCount: number };
      }>("/api/payroll/overview").catch(() => null),
      requestedPeriodId
        ? fetchJson<{ id: string; periodKey: string; cycle: string }>(`/api/payroll/periods/${requestedPeriodId}`).catch(() => null)
        : Promise.resolve(null),
    ]);
    const picked = periodsResp ?? overview?.activePeriod ?? null;
    const usdStr = overview ? `US$${overview.projected.usd.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—";
    const zwgStr = overview && overview.projected.zwg > 0 ? ` + ZiG ${overview.projected.zwg.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "";
    const blockers: string[] = [];
    if (overview?.needs.missingSalaryCount) blockers.push(`${overview.needs.missingSalaryCount} without a salary`);
    if (overview?.needs.missingPayoutCount) blockers.push(`${overview.needs.missingPayoutCount} missing bank/mobile details`);

    return {
      period: picked ? { id: picked.id, label: picked.periodKey, sub: picked.cycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly" } : null,
      projected: overview ? `${usdStr}${zwgStr} (${overview.activeStaffCount} active staff)` : "Calculated on submit",
      readiness: blockers.length > 0 ? blockers.join(" · ") : "All active staff ready",
      _hasBlockers: blockers.length > 0,
      notes: "",
    };
  },
  sections: [
    {
      fields: [
        { id: "period", t: "auto", l: "Payroll period", noun: "hr-payroll-period", needed: "Select or add an open payroll period.", p: "Search or add YYYY-MM…" },
        { id: "projected", t: "read", l: "Projected base payroll", mono: true },
        { id: "readiness", t: "read", l: "Payday readiness", tone: (v) => (v._hasBlockers ? "warn" : "ok") },
        { id: "notes", t: "area", l: "Run notes", opt: true, rows: 2, p: "Optional note for approvers" },
      ],
    },
  ],
  note: "Creates a Draft run you can review, adjust, and submit before any money moves.",
  primary: "Calculate draft run",
  done: "Draft payroll run calculated.",
  open: (res) => {
    const id = (res as { id?: string; run?: { id?: string } } | null)?.id ?? (res as { run?: { id?: string } } | null)?.run?.id;
    return id ? `/payroll/runs/${id}` : null;
  },
  submit: (v) => {
    const periodId = pickedId(v.period);
    if (!periodId) return null;
    return {
      method: "POST",
      url: `/api/payroll/periods/${periodId}/generate-run`,
      body: { notes: str(v.notes) || undefined },
    };
  },
  invalidate: INVALIDATE_PAYROLL,
  requires: [["hr.payroll", "create"]],
};

/* ──────────────────────────────────────────────────────────────────────────
   5. Adjustment (`payroll-adjustment`) & Disbursement Batch (`payroll-disbursement`)
   ────────────────────────────────────────────────────────────────────────── */

const payrollAdjustment: SheetKind = {
  title: "Add payroll adjustment",
  sub: "Add a one-off bonus, allowance, or deduction to this draft payroll run.",
  cur: "US$",
  load: async (ctx) => ({
    _runId: ctx.params.get("run") ?? ctx.id ?? "",
    employee: null,
    direction: "Addition (+)",
    amount: "",
    reason: "",
  }),
  sections: [
    {
      fields: [
        { id: "employee", t: "auto", l: "Employee", noun: "hr-employee", needed: "Select an employee.", p: "Search staff…" },
        { id: "direction", t: "seg", l: "Type", o: ["Addition (+)", "Deduction (−)"] },
        { id: "amount", t: "money", l: "Amount", cur: "US$", needed: "Enter an amount." },
        { id: "reason", t: "area", l: "Reason", rows: 2, needed: "Explain the adjustment.", p: "e.g. Weekend call-out bonus" },
      ],
    },
  ],
  note: "Adjustment is added to the run and shown on the employee's payslip.",
  primary: "Add adjustment",
  done: "Adjustment added to run.",
  submit: (v) => {
    const runId = str(v._runId);
    const employeeId = pickedId(v.employee);
    if (!runId || !employeeId) return null;
    const raw = Math.abs(num(v.amount));
    const amountDelta = v.direction === "Deduction (−)" ? -raw : raw;
    return {
      method: "POST",
      url: `/api/payroll/runs/${runId}/adjustments`,
      body: { employeeId, amountDelta, reason: str(v.reason) },
    };
  },
  invalidate: INVALIDATE_PAYROLL,
  requires: [["hr.payroll", "update"]],
};

const payrollDisbursement: SheetKind = {
  title: "New payout batch",
  sub: "Group an approved payroll run into a bank, mobile money, or cash disbursement batch.",
  cur: "US$",
  load: async (ctx) => {
    const runId = ctx.params.get("run") ?? ctx.id;
    let run: PickedOption | null = null;
    if (runId) {
      const r = await fetchJson<{ id: string; runNumber: number; period: { periodKey: string } }>(`/api/payroll/runs/${runId}`).catch(() => null);
      if (r) run = { id: r.id, label: `Run ${r.runNumber} · ${r.period.periodKey}`, sub: "Approved" };
    }
    return { run, method: "Bank transfer", cashCustodian: "", notes: "" };
  },
  sections: [
    {
      fields: [
        { id: "run", t: "auto", l: "Approved payroll run", noun: "hr-payroll-run", needed: "Select an approved run.", p: "Search runs…" },
        { id: "method", t: "seg", l: "Payout method", o: PAYOUT_METHOD_OPTIONS },
        { id: "cashCustodian", t: "text", l: "Cash custodian", opt: true, show: (v) => v.method === "Cash", p: "Person issuing cash envelopes" },
        { id: "notes", t: "area", l: "Batch notes", opt: true, rows: 2 },
      ],
    },
  ],
  note: "Generates one disbursement line per eligible employee in the run.",
  primary: "Create payout batch",
  done: "Disbursement batch created.",
  open: (res) => {
    const id = (res as { id?: string } | null)?.id;
    return id ? `/payroll/disbursements/${id}` : null;
  },
  submit: (v) => {
    const payrollRunId = pickedId(v.run);
    if (!payrollRunId) return null;
    const method = v.method === "Cash" ? "CASH" : v.method === "Mobile money" ? "MOBILE" : "BANK";
    return {
      method: "POST",
      url: "/api/disbursements/batches",
      body: {
        payrollRunId,
        method,
        cashCustodian: method === "CASH" ? str(v.cashCustodian) || undefined : undefined,
        notes: str(v.notes) || undefined,
      },
    };
  },
  invalidate: INVALIDATE_PAYROLL,
  requires: [["hr.disbursements", "create"]],
};

/* ──────────────────────────────────────────────────────────────────────────
   6. Leave (`hr-leave`), Attendance (`hr-attendance`), Roster (`hr-roster`), Incident (`hr-incident`)
   ────────────────────────────────────────────────────────────────────────── */

const hrLeave: SheetKind = {
  title: "Record leave",
  sub: "Log a leave request. Unpaid leave automatically adjusts the employee's next payroll run.",
  cur: "US$",
  load: async (ctx) => {
    const empId = ctx.params.get("employee") ?? ctx.id;
    let employee: PickedOption | null = null;
    if (empId) {
      const emp = await fetchJson<{ id: string; name: string; employeeId: string }>(`/api/employees/${empId}`).catch(() => null);
      if (emp) employee = { id: emp.id, label: emp.name, sub: emp.employeeId };
    }
    return { employee, leaveType: null, startDate: todayIso(), endDate: todayIso(), reason: "" };
  },
  sections: [
    {
      fields: [
        { id: "employee", t: "auto", l: "Employee", noun: "hr-employee", needed: "Select an employee.", p: "Search staff…" },
        { id: "leaveType", t: "auto", l: "Leave type", noun: "hr-leave-type", needed: "Select a leave type.", p: "Search or add leave type…" },
        { id: "startDate", t: "date", l: "Start date", half: true, needed: "Choose a start date." },
        { id: "endDate", t: "date", l: "End date", half: true, needed: "Choose an end date." },
        { id: "reason", t: "area", l: "Reason", rows: 2, needed: "Enter a short reason.", p: "e.g. Annual family holiday" },
      ],
    },
  ],
  note: "Working days are calculated automatically excluding weekends and public holidays.",
  primary: "Record leave",
  done: "Leave request recorded.",
  submit: (v) => ({
    method: "POST",
    url: "/api/people/leave/requests",
    body: {
      employeeId: pickedId(v.employee),
      leaveTypeId: pickedId(v.leaveType),
      startDate: v.startDate,
      endDate: v.endDate,
      reason: str(v.reason),
    },
  }),
  invalidate: INVALIDATE_HR,
  requires: [["hr.leave", "create"]],
};

const hrAttendance: SheetKind = {
  title: "Mark attendance",
  sub: "Record a daily attendance entry and any overtime hours.",
  cur: "US$",
  sections: [
    {
      fields: [
        { id: "employee", t: "auto", l: "Employee", noun: "hr-employee", needed: "Select an employee.", p: "Search staff…" },
        { id: "date", t: "date", l: "Date", half: true, v: () => todayIso(), needed: "Choose a date." },
        { id: "shift", t: "text", l: "Shift", half: true, v: "DAY", o: ["DAY", "NIGHT", "MORNING", "AFTERNOON"] },
        { id: "status", t: "seg", l: "Status", o: ["Present", "Late", "Half day", "Excused", "Absent"], v: "Present" },
        { id: "overtime", t: "text", l: "Overtime hours", half: true, mono: true, inputMode: "decimal", opt: true, p: "0" },
        { id: "notes", t: "area", l: "Notes", opt: true, rows: 2 },
      ],
    },
  ],
  note: "Approved overtime hours feed straight into the next payroll run.",
  primary: "Save attendance",
  done: "Attendance saved.",
  submit: (v) => {
    const statusMap: Record<string, string> = {
      Present: "PRESENT",
      Late: "LATE",
      "Half day": "HALF_DAY",
      Excused: "EXCUSED",
      Absent: "ABSENT",
    };
    return {
      method: "POST",
      url: "/api/attendance",
      body: {
        employeeId: pickedId(v.employee),
        date: v.date || todayIso(),
        shift: str(v.shift) || "DAY",
        status: statusMap[str(v.status)] ?? "PRESENT",
        overtime: num(v.overtime) || 0,
        notes: str(v.notes) || undefined,
      },
    };
  },
  invalidate: INVALIDATE_HR,
  requires: [["hr.attendance", "create"]],
};

const hrRoster: SheetKind = {
  title: "New roster / crew",
  sub: "Create a shift group with a leader and site.",
  cur: "US$",
  sections: [
    {
      fields: [
        { id: "name", t: "text", l: "Roster name", needed: "Enter a name.", p: "e.g. Day Shift Crew A" },
        { id: "code", t: "text", l: "Code", half: true, mono: true, upper: true, opt: true, p: "e.g. CREW-A" },
        { id: "site", t: "auto", l: "Site", noun: "hr-site", half: true, opt: true, p: "Search sites…" },
        { id: "leader", t: "auto", l: "Crew leader", noun: "hr-employee", opt: true, p: "Search staff…" },
      ],
    },
  ],
  note: "Add crew members and schedule shifts from the roster's record page.",
  primary: "Create roster",
  done: "Roster created.",
  open: (res) => {
    const id = (res as { id?: string } | null)?.id;
    return id ? `/people/rosters/${id}` : null;
  },
  submit: (v) => ({
    method: "POST",
    url: "/api/people/rosters",
    body: {
      name: str(v.name),
      code: str(v.code) || undefined,
      siteId: pickedId(v.site) || undefined,
      leaderEmployeeId: pickedId(v.leader) || undefined,
    },
  }),
  invalidate: INVALIDATE_HR,
  requires: [["hr.attendance", "create"]],
};

const hrIncident: SheetKind = {
  title: "Log workforce incident",
  sub: "Record a disciplinary, safety, or grievance incident against an employee.",
  cur: "US$",
  load: async (ctx) => {
    const empId = ctx.params.get("employee") ?? ctx.id;
    let employee: PickedOption | null = null;
    if (empId) {
      const emp = await fetchJson<{ id: string; name: string; employeeId: string }>(`/api/employees/${empId}`).catch(() => null);
      if (emp) employee = { id: emp.id, label: emp.name, sub: emp.employeeId };
    }
    return { employee, title: "", incidentType: "DISCIPLINARY", severity: "Medium", incidentDate: todayIso(), description: "" };
  },
  sections: [
    {
      fields: [
        { id: "employee", t: "auto", l: "Employee", noun: "hr-employee", needed: "Select an employee.", p: "Search staff…" },
        { id: "title", t: "text", l: "Summary", needed: "Enter a short summary.", p: "e.g. Late arrival warning" },
        { id: "incidentType", t: "text", l: "Category", half: true, o: ["DISCIPLINARY", "SAFETY", "GRIEVANCE", "PERFORMANCE", "OTHER"] },
        { id: "incidentDate", t: "date", l: "Date", half: true, needed: "Choose a date." },
        { id: "severity", t: "seg", l: "Severity", o: ["Low", "Medium", "High", "Critical"] },
        { id: "description", t: "area", l: "Details", rows: 3, needed: "Describe what happened." },
      ],
    },
  ],
  note: "Visible to managers and HR in the employee's record.",
  primary: "Log incident",
  done: "Incident logged.",
  open: (res) => {
    const id = (res as { id?: string } | null)?.id;
    return id ? `/people/incidents/${id}` : null;
  },
  submit: (v) => ({
    method: "POST",
    url: "/api/hr/incidents",
    body: {
      employeeId: pickedId(v.employee),
      title: str(v.title),
      incidentType: str(v.incidentType) || "DISCIPLINARY",
      severity: str(v.severity).toUpperCase() || "MEDIUM",
      incidentDate: v.incidentDate || todayIso(),
      description: str(v.description),
    },
  }),
  invalidate: INVALIDATE_HR,
  requires: [["hr.employees", "create"]],
};

export const HR_SHEETS: Readonly<Record<string, SheetKind>> = {
  "hr-employee": hrEmployee,
  "hr-compensation": hrCompensation,
  "hr-department": hrDepartment,
  "hr-pay-grade": hrPayGrade,
  "hr-leave": hrLeave,
  "hr-attendance": hrAttendance,
  "hr-roster": hrRoster,
  "hr-incident": hrIncident,
  "payroll-period": payrollPeriod,
  "payroll-run-new": payrollRunNew,
  "payroll-adjustment": payrollAdjustment,
  "payroll-disbursement": payrollDisbursement,
};
