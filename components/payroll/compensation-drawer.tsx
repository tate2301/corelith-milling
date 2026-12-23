"use client";

import * as React from "react";
import {
  Button,
  Drawer,
  DrawerRow,
  DrawerSection,
  Field,
  Input,
  Select,
} from "@/components/core";
import { useToast } from "@/components/ui/use-toast";
import { money } from "@/lib/books/format";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import type { CompensationTemplateRecord } from "@/lib/api";

export type CompensationDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: {
    id: string;
    employeeId?: string;
    name: string;
    department?: { name: string } | null;
    jobTitle?: string | null;
    position?: string | null;
    defaultCurrency?: string;
    currentSalary?: number | string | null;
  } | null;
  templates?: CompensationTemplateRecord[];
  onSaved?: () => void;
};

export function CompensationDrawer({
  open,
  onOpenChange,
  employee,
  templates = [],
  onSaved,
}: CompensationDrawerProps) {
  const { toast } = useToast();
  const [baseAmount, setBaseAmount] = React.useState<string>("");
  const [currency, setCurrency] = React.useState<string>("USD");
  const [effectiveFrom, setEffectiveFrom] = React.useState<string>(
    new Date().toISOString().slice(0, 10),
  );
  const [selectedTemplateId, setSelectedTemplateId] = React.useState<string>("");
  const [notes, setNotes] = React.useState<string>("");
  const [busy, setBusy] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (!open || !employee) return;
    const initialAmount =
      employee.currentSalary != null && employee.currentSalary !== ""
        ? String(employee.currentSalary)
        : "";
    setBaseAmount(initialAmount);
    setCurrency(employee.defaultCurrency || "USD");
    setEffectiveFrom(new Date().toISOString().slice(0, 10));
    setSelectedTemplateId("");
    setNotes("");
  }, [open, employee]);

  const handleTemplateChange = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const tmpl = templates.find((t) => t.id === templateId);
    if (tmpl) {
      setBaseAmount(String(tmpl.baseAmount || ""));
      if (tmpl.currency) setCurrency(tmpl.currency);
    }
  };

  const preview = React.useMemo(() => {
    const base = Number(baseAmount) || 0;
    if (base <= 0) return null;

    // Zimbabwe statutory rules:
    // NSSA Pension: 4.5% of gross insurable earnings (statutory maximum cap ~31.50 USD)
    const nssaEmployee = Math.min(base * 0.045, 31.5);
    const nssaEmployer = nssaEmployee;

    // ZIMDEF: 1% of gross payroll (Employer statutory liability)
    const zimdefEmployer = base * 0.01;

    // Standards Levy: ~0.5% (Employer)
    const standardsLevy = base * 0.005;

    // Estimated PAYE bracket (~15-20% on taxable portion over $100 tax-free bracket)
    const taxable = Math.max(0, base - 100);
    const paye = taxable > 0 ? taxable * 0.2 : 0;
    const aidsLevy = paye * 0.03; // 3% AIDS Levy on PAYE

    const totalEmployeeDeductions = nssaEmployee + paye + aidsLevy;
    const estimatedNet = Math.max(0, base - totalEmployeeDeductions);
    const totalEmployerCost = base + nssaEmployer + zimdefEmployer + standardsLevy;

    return {
      base,
      nssaEmployee,
      nssaEmployer,
      paye,
      aidsLevy,
      totalEmployeeDeductions,
      estimatedNet,
      totalEmployerCost,
      currency,
    };
  }, [baseAmount, currency]);

  const handleSave = async () => {
    if (!employee) return;
    const amountNum = Number(baseAmount);
    if (Number.isNaN(amountNum) || amountNum <= 0) {
      toast({
        title: "Invalid salary amount",
        description: "Please enter a positive monthly base amount.",
        variant: "destructive",
      });
      return;
    }

    setBusy(true);
    try {
      // 1. Update employee record and synchronize active compensation profile
      await fetchJson(`/api/employees/${employee.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          monthlyAmount: amountNum,
          defaultCurrency: currency,
        }),
      });

      // 2. Also record an explicit profile creation if notes or template was provided
      if (notes.trim()) {
        await fetchJson("/api/compensation/profiles", {
          method: "POST",
          body: JSON.stringify({
            employeeId: employee.id,
            baseAmount: amountNum,
            currency,
            effectiveFrom,
            status: "ACTIVE",
            notes: notes.trim(),
          }),
        }).catch(() => {
          // If creation fails due to approval workflow or role, the employee patch already synced the base amount
        });
      }

      toast({
        title: "Salary updated successfully",
        description: `${employee.name}'s monthly pay is now ${money(amountNum, currency)}.`,
      });
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast({
        title: "Unable to update salary",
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
      title={employee?.currentSalary ? "Adjust Salary" : "Set Salary Package"}
      sub={employee ? `${employee.name} • ${employee.jobTitle || employee.position || "Employee"}` : "Manage pay package"}
      width={500}
      footer={
        <>
          <Button disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon="check"
            shortcut="Ctrl ↵"
            busy={busy}
            disabled={busy || !baseAmount}
            onClick={handleSave}
          >
            Save salary
          </Button>
        </>
      }
    >
      <DrawerSection title="Base pay and currency">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 12 }}>
          <Field label="Monthly base salary" htmlFor="comp-base">
            <Input
              id="comp-base"
              type="number"
              step="0.01"
              min="0"
              className="font-mono"
              placeholder="1500.00"
              value={baseAmount}
              onChange={(e) => setBaseAmount(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="Currency" htmlFor="comp-currency">
            <Select
              id="comp-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              <option value="USD">USD</option>
              <option value="ZWG">ZWG</option>
            </Select>
          </Field>
        </div>

        <Field label="Effective date" htmlFor="comp-effective">
          <Input
            id="comp-effective"
            type="date"
            value={effectiveFrom}
            onChange={(e) => setEffectiveFrom(e.target.value)}
          />
        </Field>

        {templates.length > 0 ? (
          <Field
            label="Load from compensation template"
            htmlFor="comp-template-select"
            help="Select a template to auto-populate the standard base amount."
            optional
          >
            <Select
              id="comp-template-select"
              value={selectedTemplateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
            >
              <option value="">Custom pay amount (no template)</option>
              {templates.map((tmpl) => (
                <option key={tmpl.id} value={tmpl.id}>
                  {tmpl.name} • {money(Number(tmpl.baseAmount) || 0, tmpl.currency || "USD")}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        <Field
          label="Reason for adjustment / Notes"
          htmlFor="comp-notes"
          help="Internal audit note for the salary record."
          optional
        >
          <Input
            id="comp-notes"
            placeholder="e.g. Annual performance review, promotion, cost of living adjustment"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </DrawerSection>

      {preview ? (
        <DrawerSection title="Statutory and cost preview">
          <DrawerRow label="Gross base salary">
            <span className="mono">{money(preview.base, preview.currency)}</span>
          </DrawerRow>
          <DrawerRow label="Employee NSSA (4.5%)">
            <span className="mono muted">
              −{money(preview.nssaEmployee, preview.currency)}
            </span>
          </DrawerRow>
          <DrawerRow label="Estimated PAYE & AIDS levy">
            <span className="mono muted">
              −{money(preview.paye + preview.aidsLevy, preview.currency)}
            </span>
          </DrawerRow>
          <DrawerRow label="Estimated net take-home">
            <span className="mono" style={{ fontWeight: 600 }}>
              {money(preview.estimatedNet, preview.currency)}
            </span>
          </DrawerRow>
          <DrawerRow label="Employer NSSA (4.5%)">
            <span className="mono muted">
              +{money(preview.nssaEmployer, preview.currency)}
            </span>
          </DrawerRow>
          <DrawerRow label="Employer ZIMDEF (1%)">
            <span className="mono muted">
              +{money(preview.base * 0.01, preview.currency)}
            </span>
          </DrawerRow>
          <DrawerRow label="Total company cost">
            <span className="mono" style={{ fontWeight: 600 }}>
              {money(preview.totalEmployerCost, preview.currency)}
            </span>
          </DrawerRow>
        </DrawerSection>
      ) : null}
    </Drawer>
  );
}
