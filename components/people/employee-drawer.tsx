"use client";

import * as React from "react";
import {
  Button,
  Check,
  Drawer,
  DrawerRow,
  DrawerSection,
  Field,
  Icon,
  Input,
  Person,
  Select,
} from "@/components/core";
import { useToast } from "@/components/ui/use-toast";
import type {
  CompensationTemplateRecord,
  DepartmentRecord,
  EmployeeSummary,
  JobGradeRecord,
} from "@/lib/api";
import { getApiErrorMessage } from "@/lib/api-client";
import { EMPLOYMENT_TYPE_LABEL } from "@/components/records/people-directory";
import { money } from "@/lib/books/format";

export type EmployeeDrawerForm = {
  name: string;
  phone: string;
  email: string;
  nationalIdNumber: string;
  passportPhotoUrl: string;
  dateOfBirth: string;
  hasDisability: boolean;
  nextOfKinName: string;
  nextOfKinPhone: string;
  villageOfOrigin: string;
  jobTitle: string;
  position: string;
  departmentId: string;
  gradeId: string;
  supervisorId: string;
  employmentType: "FULL_TIME" | "PART_TIME" | "CONTRACT" | "CASUAL";
  hireDate: string;
  defaultCurrency: string;
  isActive: boolean;
  // Statutory
  taxNumber: string;
  nssaNumber: string;
  taxStatus: "STANDARD" | "EXEMPT" | "CONTRACTOR";
  // Banking & Payout
  payoutMethod: "BANK" | "MOBILE" | "CASH";
  bankName: string;
  bankAccountNumber: string;
  bankBranchCode: string;
  mobileMoneyProvider: string;
  mobileMoneyNumber: string;
  // Compensation
  compensationTemplateId: string;
  monthlyAmount: string;
};

/** Optional fields the update route lets a person clear, with `null`. */
const CLEARABLE = [
  "nationalIdNumber",
  "departmentId",
  "gradeId",
  "supervisorId",
  "jobTitle",
  "dateOfBirth",
  "taxNumber",
  "nssaNumber",
  "bankName",
  "bankAccountNumber",
  "bankBranchCode",
  "mobileMoneyProvider",
  "mobileMoneyNumber",
  "villageOfOrigin",
  "nextOfKinName",
  "nextOfKinPhone",
] as const;

/**
 * The request body for the employees API from the drawer's form.
 */
export function employeeRequestBody(
  form: EmployeeDrawerForm,
  isEdit: boolean,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(form)) {
    // The sign-in email is not part of the employee table record.
    if (key === "email") continue;
    if (key === "payoutMethod") continue;

    // Handle monthlyAmount separately as a number
    if (key === "monthlyAmount") {
      if (value !== "" && value !== undefined && !Number.isNaN(Number(value))) {
        body.monthlyAmount = Number(value);
      }
      continue;
    }

    // Do not include template ID on edit unless explicitly handled
    if (key === "compensationTemplateId" && isEdit) {
      continue;
    }

    if (value === "" || value === undefined) {
      if (isEdit && (CLEARABLE as readonly string[]).includes(key)) {
        body[key] = null;
      }
      continue;
    }

    body[key] = value;
  }

  // Graceful fallback for non-null legacy DB string fields
  if (!body.villageOfOrigin && !isEdit) {
    body.villageOfOrigin = "";
  }
  if (!body.passportPhotoUrl && !isEdit) {
    body.passportPhotoUrl = "";
  }
  if (!body.nextOfKinName && !isEdit) {
    body.nextOfKinName = "";
  }
  if (!body.nextOfKinPhone && !isEdit) {
    body.nextOfKinPhone = "";
  }

  return body;
}

const EMPTY_FORM: EmployeeDrawerForm = {
  name: "",
  phone: "",
  email: "",
  nationalIdNumber: "",
  passportPhotoUrl: "",
  dateOfBirth: "",
  hasDisability: false,
  nextOfKinName: "",
  nextOfKinPhone: "",
  villageOfOrigin: "",
  jobTitle: "",
  position: "SUPPORT_STAFF",
  departmentId: "",
  gradeId: "",
  supervisorId: "",
  employmentType: "FULL_TIME",
  hireDate: new Date().toISOString().slice(0, 10),
  defaultCurrency: "USD",
  isActive: true,
  taxNumber: "",
  nssaNumber: "",
  taxStatus: "STANDARD",
  payoutMethod: "CASH",
  bankName: "",
  bankAccountNumber: "",
  bankBranchCode: "",
  mobileMoneyProvider: "EcoCash",
  mobileMoneyNumber: "",
  compensationTemplateId: "",
  monthlyAmount: "",
};

export type ExtendedEmployeeSummary = Omit<EmployeeSummary, "fixedSalary"> & {
  jobTitle?: string | null;
  dateOfBirth?: string | null;
  hasDisability?: boolean;
  taxNumber?: string | null;
  nssaNumber?: string | null;
  taxStatus?: "STANDARD" | "EXEMPT" | "CONTRACTOR" | string;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankBranchCode?: string | null;
  mobileMoneyProvider?: string | null;
  mobileMoneyNumber?: string | null;
  fixedSalary?: { monthlyAmount: number | string; currency?: string } | number | string | null;
  compensationProfiles?: Array<{ baseAmount: number | string; currency?: string; status?: string }>;
};

export function EmployeeDrawer({
  open,
  onOpenChange,
  employee,
  departments,
  grades,
  templates = [],
  supervisors,
  positionOptions = [],
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee?: ExtendedEmployeeSummary | null;
  departments: DepartmentRecord[];
  grades: JobGradeRecord[];
  templates?: CompensationTemplateRecord[];
  supervisors: EmployeeSummary[];
  positionOptions?: Array<{ value: string; label: string }>;
  onSaved?: (saved: EmployeeDrawerForm, isEdit: boolean) => Promise<void> | void;
}) {
  const { toast } = useToast();
  const [form, setForm] = React.useState<EmployeeDrawerForm>(EMPTY_FORM);
  const [busy, setBusy] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const isEdit = Boolean(employee);

  React.useEffect(() => {
    if (!open) return;
    if (employee) {
      const activeProfile = employee.compensationProfiles?.find((p) => p.status === "ACTIVE") || employee.compensationProfiles?.[0];
      const existingSalary =
        activeProfile?.baseAmount ??
        (typeof employee.fixedSalary === "object" && employee.fixedSalary !== null
          ? employee.fixedSalary.monthlyAmount
          : employee.fixedSalary) ??
        "";

      const method: "BANK" | "MOBILE" | "CASH" = employee.bankAccountNumber
        ? "BANK"
        : employee.mobileMoneyNumber
          ? "MOBILE"
          : "CASH";

      setForm({
        name: employee.name || "",
        phone: employee.phone || "",
        email: employee.user?.email || "",
        nationalIdNumber: employee.nationalIdNumber || "",
        passportPhotoUrl: employee.passportPhotoUrl || "",
        dateOfBirth: employee.dateOfBirth ? String(employee.dateOfBirth).slice(0, 10) : "",
        hasDisability: Boolean(employee.hasDisability),
        nextOfKinName: employee.nextOfKinName || "",
        nextOfKinPhone: employee.nextOfKinPhone || "",
        villageOfOrigin: employee.villageOfOrigin || "",
        jobTitle: employee.jobTitle || "",
        position: employee.position || positionOptions[0]?.value || "SUPPORT_STAFF",
        departmentId: employee.departmentId || "",
        gradeId: employee.gradeId || "",
        supervisorId: employee.supervisorId || "",
        employmentType: (employee.employmentType as EmployeeDrawerForm["employmentType"]) || "FULL_TIME",
        hireDate: employee.hireDate ? String(employee.hireDate).slice(0, 10) : new Date().toISOString().slice(0, 10),
        defaultCurrency: employee.defaultCurrency || "USD",
        isActive: employee.isActive,
        taxNumber: employee.taxNumber || "",
        nssaNumber: employee.nssaNumber || "",
        taxStatus: (employee.taxStatus as EmployeeDrawerForm["taxStatus"]) || "STANDARD",
        payoutMethod: method,
        bankName: employee.bankName || "",
        bankAccountNumber: employee.bankAccountNumber || "",
        bankBranchCode: employee.bankBranchCode || "",
        mobileMoneyProvider: employee.mobileMoneyProvider || "EcoCash",
        mobileMoneyNumber: employee.mobileMoneyNumber || "",
        compensationTemplateId: "",
        monthlyAmount: existingSalary ? String(existingSalary) : "",
      });
    } else {
      setForm({
        ...EMPTY_FORM,
        position: positionOptions[0]?.value || "SUPPORT_STAFF",
        hireDate: new Date().toISOString().slice(0, 10),
      });
    }
    setErrors({});
  }, [open, employee, positionOptions]);

  const set = (key: keyof EmployeeDrawerForm) => (
    event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const val = event.target.value;
    setForm((curr) => ({ ...curr, [key]: val }));
    if (errors[key]) {
      setErrors((curr) => {
        const next = { ...curr };
        delete next[key];
        return next;
      });
    }
  };

  const handleUploadPhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("context", "employee-passport");
      fd.append("file", file);

      const res = await fetch("/api/uploads", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || "Photo upload failed");
      }
      setForm((curr) => ({ ...curr, passportPhotoUrl: data.url }));
      toast({ title: "Photo attached", variant: "success" });
    } catch (err) {
      toast({
        title: "Photo upload failed",
        description: err instanceof Error ? err.message : "Check connection",
        variant: "destructive",
      });
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  // Live Compensation preview calculation
  const selectedTemplate = React.useMemo(() => {
    return templates.find((t) => t.id === form.compensationTemplateId) || null;
  }, [templates, form.compensationTemplateId]);

  // When a template is selected, sync monthlyAmount
  React.useEffect(() => {
    if (selectedTemplate) {
      setForm((curr) => ({
        ...curr,
        monthlyAmount: String(selectedTemplate.baseAmount || ""),
        defaultCurrency: selectedTemplate.currency || curr.defaultCurrency,
      }));
    }
  }, [selectedTemplate]);

  const compensationPreview = React.useMemo(() => {
    const base = Number(form.monthlyAmount) || Number(selectedTemplate?.baseAmount) || 0;
    if (base <= 0) return null;

    // Statutory NSSA 4.5% estimate (capped at $31.50 in standard Zim rules)
    const nssa = Math.min(base * 0.045, 31.5);
    // Estimated PAYE bracket estimate (effective ~15-20% on taxable portion over $100)
    const taxable = Math.max(0, base - 100);
    const paye = taxable > 0 ? taxable * 0.2 : 0;
    const deductions = nssa + paye;
    const net = Math.max(0, base - deductions);

    return {
      currency: form.defaultCurrency || selectedTemplate?.currency || "USD",
      base,
      nssa,
      paye,
      deductions,
      net,
    };
  }, [form.monthlyAmount, form.defaultCurrency, selectedTemplate]);

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (!form.name.trim()) nextErrors.name = "Full name is required";
    if (!form.phone.trim()) nextErrors.phone = "Phone number is required";
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setBusy(true);
    try {
      if (onSaved) {
        await onSaved(form, isEdit);
      }
      onOpenChange(false);
    } catch (err) {
      toast({
        title: isEdit ? "Unable to update employee" : "Unable to create employee",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}
      title={isEdit ? `Edit ${form.name || "Employee"}` : "New employee"}
      sub={
        isEdit
          ? "Update team placement, role, statutory, and payment details."
          : "Add a member of staff to the team, payroll, and statutory reporting."
      }
      width={560}
      footer={
        <>
          <Button disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={isEdit ? "check" : "plus"}
            shortcut="Ctrl ↵"
            busy={busy}
            disabled={busy}
            onClick={handleSave}
          >
            {isEdit ? "Save changes" : "Add employee"}
          </Button>
        </>
      }
    >
      {/* SECTION 1: Identity & Contact */}
      <DrawerSection title="Identity and contact">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="flex items-center gap-4">
          <Person name={form.name || "Employee"} src={form.passportPhotoUrl || undefined} />
          <div className="flex-1">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-line bg-surface text-sm font-medium text-ink cursor-pointer hover:bg-surface-hover transition-colors">
              <Icon name="upload" />
              {uploading ? "Uploading..." : form.passportPhotoUrl ? "Change photo" : "Upload photo"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={handleUploadPhoto}
              />
            </label>
            <span className="block text-sm text-muted mt-1">
              Passport photo or team headshot (optional)
            </span>
          </div>
        </div>

        <Field label="Full name" htmlFor="emp-name" error={errors.name}>
          <Input
            id="emp-name"
            placeholder="e.g. Tendai Chikore"
            value={form.name}
            onChange={set("name")}
            autoFocus={!isEdit}
          />
        </Field>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Phone number" htmlFor="emp-phone" error={errors.phone}>
            <Input
              id="emp-phone"
              inputMode="tel"
              placeholder="+263 77..."
              value={form.phone}
              onChange={set("phone")}
            />
          </Field>
          <Field label="Email" htmlFor="emp-email" optional>
            <Input
              id="emp-email"
              type="email"
              placeholder="tendai@company.com"
              value={form.email}
              onChange={set("email")}
            />
          </Field>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="National ID" htmlFor="emp-national-id" optional>
            <Input
              id="emp-national-id"
              className="font-mono"
              placeholder="63-123456-X-78"
              value={form.nationalIdNumber}
              onChange={set("nationalIdNumber")}
            />
          </Field>
          <Field label="Date of birth" htmlFor="emp-dob" optional>
            <Input
              id="emp-dob"
              type="date"
              value={form.dateOfBirth}
              onChange={set("dateOfBirth")}
            />
          </Field>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Next of kin name" htmlFor="emp-nok-name" optional>
            <Input
              id="emp-nok-name"
              placeholder="Contact person"
              value={form.nextOfKinName}
              onChange={set("nextOfKinName")}
            />
          </Field>
          <Field label="Next of kin phone" htmlFor="emp-nok-phone" optional>
            <Input
              id="emp-nok-phone"
              inputMode="tel"
              placeholder="+263..."
              value={form.nextOfKinPhone}
              onChange={set("nextOfKinPhone")}
            />
          </Field>
        </div>

        <Field label="Home town or address" htmlFor="emp-village" optional>
          <Input
            id="emp-village"
            placeholder="Harare, Borrowdale"
            value={form.villageOfOrigin}
            onChange={set("villageOfOrigin")}
          />
        </Field>
        </div>
      </DrawerSection>

      {/* SECTION 2: Role & Placement */}
      <DrawerSection title="Role and placement">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <Field label="Job title" htmlFor="emp-job-title" optional>
          <Input
            id="emp-job-title"
            placeholder="Senior Accountant, Software Engineer, Store Lead"
            value={form.jobTitle}
            onChange={set("jobTitle")}
          />
        </Field>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Department" htmlFor="emp-dept" optional>
            <Select id="emp-dept" value={form.departmentId} onChange={set("departmentId")}>
              <option value="">No department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Position category" htmlFor="emp-position">
            <Select id="emp-position" value={form.position} onChange={set("position")}>
              {positionOptions.map((pos) => (
                <option key={pos.value} value={pos.value}>
                  {pos.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Employment type" htmlFor="emp-type">
            <Select id="emp-type" value={form.employmentType} onChange={set("employmentType")}>
              {(["FULL_TIME", "PART_TIME", "CONTRACT", "CASUAL"] as const).map((type) => (
                <option key={type} value={type}>
                  {EMPLOYMENT_TYPE_LABEL[type]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Hire date" htmlFor="emp-hire">
            <Input
              id="emp-hire"
              type="date"
              value={form.hireDate}
              onChange={set("hireDate")}
            />
          </Field>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Job grade" htmlFor="emp-grade" optional>
            <Select id="emp-grade" value={form.gradeId} onChange={set("gradeId")}>
              <option value="">Standard grade</option>
              {grades.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.code})
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Reports to" htmlFor="emp-supervisor" optional>
            <Select id="emp-supervisor" value={form.supervisorId} onChange={set("supervisorId")}>
              <option value="">Nobody</option>
              {supervisors
                .filter((s) => s.id !== employee?.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        </div>
      </DrawerSection>

      {/* SECTION 3: Statutory & Tax Identity */}
      <DrawerSection title="Statutory and tax">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="ZIMRA BP number" htmlFor="emp-tax" optional>
            <Input
              id="emp-tax"
              className="font-mono"
              placeholder="200123456"
              value={form.taxNumber}
              onChange={set("taxNumber")}
            />
          </Field>
          <Field label="NSSA number" htmlFor="emp-nssa" optional>
            <Input
              id="emp-nssa"
              className="font-mono"
              placeholder="1234567A"
              value={form.nssaNumber}
              onChange={set("nssaNumber")}
            />
          </Field>
        </div>

        <Field label="Tax status" htmlFor="emp-tax-status">
          <Select id="emp-tax-status" value={form.taxStatus} onChange={set("taxStatus")}>
            <option value="STANDARD">Standard PAYE</option>
            <option value="EXEMPT">Tax exempt</option>
            <option value="CONTRACTOR">Independent contractor</option>
          </Select>
        </Field>

        <Check
          checked={form.hasDisability}
          onCheckedChange={(checked) =>
            setForm((curr) => ({ ...curr, hasDisability: checked }))
          }
          label="Eligible for disability tax credit"
        />
        </div>
      </DrawerSection>

      {/* SECTION 4: Payment & Banking Details */}
      <DrawerSection title="Payment and banking">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <Field label="Disbursement method" htmlFor="emp-payout-method">
          <Select
            id="emp-payout-method"
            value={form.payoutMethod}
            onChange={(e) =>
              setForm((curr) => ({
                ...curr,
                payoutMethod: e.target.value as "BANK" | "MOBILE" | "CASH",
              }))
            }
          >
            <option value="BANK">Bank transfer</option>
            <option value="MOBILE">Mobile money (EcoCash, OneMoney, InnBucks)</option>
            <option value="CASH">Cash custodian</option>
          </Select>
        </Field>

        {form.payoutMethod === "BANK" ? (
          <>
            <Field label="Bank name" htmlFor="emp-bank-name" optional>
              <Input
                id="emp-bank-name"
                placeholder="Stanbic Bank, CBZ, CABS"
                value={form.bankName}
                onChange={set("bankName")}
              />
            </Field>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Account number" htmlFor="emp-bank-acc" optional>
                <Input
                  id="emp-bank-acc"
                  className="font-mono"
                  placeholder="9140001234567"
                  value={form.bankAccountNumber}
                  onChange={set("bankAccountNumber")}
                />
              </Field>
              <Field label="Branch code" htmlFor="emp-bank-branch" optional>
                <Input
                  id="emp-bank-branch"
                  className="font-mono"
                  placeholder="02102"
                  value={form.bankBranchCode}
                  onChange={set("bankBranchCode")}
                />
              </Field>
            </div>
          </>
        ) : null}

        {form.payoutMethod === "MOBILE" ? (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Provider" htmlFor="emp-mobile-provider" optional>
              <Select
                id="emp-mobile-provider"
                value={form.mobileMoneyProvider}
                onChange={set("mobileMoneyProvider")}
              >
                <option value="EcoCash">EcoCash</option>
                <option value="OneMoney">OneMoney</option>
                <option value="InnBucks">InnBucks</option>
                <option value="Telecash">Telecash</option>
              </Select>
            </Field>
            <Field label="Mobile money number" htmlFor="emp-mobile-number" optional>
              <Input
                id="emp-mobile-number"
                className="font-mono"
                inputMode="tel"
                placeholder="0771234567"
                value={form.mobileMoneyNumber}
                onChange={set("mobileMoneyNumber")}
              />
            </Field>
          </div>
        ) : null}

        {form.payoutMethod === "CASH" ? (
          <p className="muted">
            Employee will be scheduled for physical cash disbursement with signing sheet.
          </p>
        ) : null}
        </div>
      </DrawerSection>

      {/* SECTION 5: Starting Compensation & Live Preview */}
      <DrawerSection title="Compensation">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 12 }}>
          <Field label="Monthly base salary" htmlFor="emp-base-amount" optional>
            <Input
              id="emp-base-amount"
              type="number"
              step="0.01"
              min="0"
              className="font-mono"
              placeholder="1200.00"
              value={form.monthlyAmount}
              onChange={set("monthlyAmount")}
            />
          </Field>
          <Field label="Currency" htmlFor="emp-currency">
            <Select id="emp-currency" value={form.defaultCurrency} onChange={set("defaultCurrency")}>
              <option value="USD">USD</option>
              <option value="ZWG">ZWG</option>
            </Select>
          </Field>
        </div>

        {templates.length > 0 ? (
          <Field
            label="Apply compensation template"
            htmlFor="emp-template"
            help="Optionally populate base pay and standard allowances or deductions."
            optional
          >
            <Select
              id="emp-template"
              value={form.compensationTemplateId}
              onChange={set("compensationTemplateId")}
            >
              <option value="">Custom pay package (no template)</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {money(Number(t.baseAmount) || 0, t.currency || "USD")} (
                  {t.employmentType || "Full time"})
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        {compensationPreview ? (
          <>
            <DrawerRow label="Gross base salary">
              <span className="mono">
                {money(compensationPreview.base, compensationPreview.currency)}
              </span>
            </DrawerRow>
            <DrawerRow label="NSSA pension (4.5%)">
              <span className="mono muted">
                −{money(compensationPreview.nssa, compensationPreview.currency)}
              </span>
            </DrawerRow>
            <DrawerRow label="Estimated PAYE">
              <span className="mono muted">
                −{money(compensationPreview.paye, compensationPreview.currency)}
              </span>
            </DrawerRow>
            <DrawerRow label="Estimated net pay">
              <span className="mono" style={{ fontWeight: 600 }}>
                {money(compensationPreview.net, compensationPreview.currency)}
              </span>
            </DrawerRow>
          </>
        ) : null}

        <Check
          checked={form.isActive}
          onCheckedChange={(checked) =>
            setForm((curr) => ({ ...curr, isActive: checked }))
          }
          label="Employee is active on staff and roster"
        />
        </div>
      </DrawerSection>
    </Drawer>
  );
}
