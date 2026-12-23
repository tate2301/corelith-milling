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
import type { CompensationTemplateRecord } from "@/lib/api";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { money } from "@/lib/books/format";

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
    compensationProfiles?: Array<{
      baseAmount: number | string;
      currency: string;
      status?: string;
    }>;
  } | null;
  templates?: CompensationTemplateRecord[];
  onSaved?: () => void;
};

type PayMode = "USD" | "ZWG" | "SPLIT";

export function CompensationDrawer({
  open,
  onOpenChange,
  employee,
  templates = [],
  onSaved,
}: CompensationDrawerProps) {
  const { toast } = useToast();
  const [payMode, setPayMode] = React.useState<PayMode>("USD");
  const [usdAmount, setUsdAmount] = React.useState<string>("");
  const [zwgAmount, setZwgAmount] = React.useState<string>("");
  const [effectiveFrom, setEffectiveFrom] = React.useState<string>(
    new Date().toISOString().slice(0, 10),
  );
  const [selectedTemplateId, setSelectedTemplateId] = React.useState<string>("");
  const [notes, setNotes] = React.useState<string>("");
  const [busy, setBusy] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (!open || !employee) return;

    const active = (employee.compensationProfiles ?? []).filter(
      (p) => (p.status ?? "ACTIVE") === "ACTIVE" && Number(p.baseAmount) > 0,
    );
    const usdProf = active.find((p) => p.currency.toUpperCase() === "USD");
    const zwgProf = active.find(
      (p) => p.currency.toUpperCase() === "ZWG" || p.currency.toUpperCase() === "ZIG",
    );

    const defCurr = (employee.defaultCurrency || "USD").toUpperCase();
    const fallbackAmt =
      employee.currentSalary != null && employee.currentSalary !== ""
        ? String(employee.currentSalary)
        : "";

    const initUsd = usdProf
      ? String(usdProf.baseAmount)
      : !zwgProf && defCurr === "USD"
        ? fallbackAmt
        : "";
    const initZwg = zwgProf
      ? String(zwgProf.baseAmount)
      : !usdProf && (defCurr === "ZWG" || defCurr === "ZIG")
        ? fallbackAmt
        : "";

    if (initUsd && initZwg) setPayMode("SPLIT");
    else if (initZwg && !initUsd) setPayMode("ZWG");
    else setPayMode("USD");

    setUsdAmount(initUsd);
    setZwgAmount(initZwg);
    setEffectiveFrom(new Date().toISOString().slice(0, 10));
    setSelectedTemplateId("");
    setNotes("");
  }, [open, employee]);

  const handleTemplateChange = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const tmpl = templates.find((t) => t.id === templateId);
    if (!tmpl) return;
    const curr = (tmpl.currency || "USD").toUpperCase();
    if (curr === "ZWG" || curr === "ZIG") {
      setZwgAmount(String(tmpl.baseAmount || ""));
      if (payMode === "USD") setPayMode("ZWG");
    } else {
      setUsdAmount(String(tmpl.baseAmount || ""));
      if (payMode === "ZWG") setPayMode("USD");
    }
  };

  const usdNum = payMode === "ZWG" ? 0 : Number(usdAmount) || 0;
  const zwgNum = payMode === "USD" ? 0 : Number(zwgAmount) || 0;
  const hasValidAmount = usdNum > 0 || zwgNum > 0;

  const usdPreview = React.useMemo(() => {
    if (usdNum <= 0) return null;
    const nssaEmployee = Math.min(usdNum * 0.045, 31.5);
    const taxable = Math.max(0, usdNum - 100);
    const paye = taxable > 0 ? taxable * 0.2 : 0;
    const aidsLevy = paye * 0.03;
    const estimatedNet = Math.max(0, usdNum - nssaEmployee - paye - aidsLevy);
    const totalEmployerCost = usdNum + nssaEmployee + usdNum * 0.015;
    return { base: usdNum, nssaEmployee, paye: paye + aidsLevy, estimatedNet, totalEmployerCost };
  }, [usdNum]);

  const handleSave = async () => {
    if (!employee) return;
    if (!hasValidAmount) {
      toast({
        title: "Invalid salary amount",
        description: "Enter a positive monthly base amount in USD, ZWG, or both.",
        variant: "destructive",
      });
      return;
    }

    const salaries = [
      { currency: "USD", monthlyAmount: Math.max(0, usdNum) },
      { currency: "ZWG", monthlyAmount: Math.max(0, zwgNum) },
    ];
    const defaultCurrency = payMode === "ZWG" ? "ZWG" : "USD";

    setBusy(true);
    try {
      await fetchJson(`/api/employees/${employee.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          defaultCurrency,
          salaries,
        }),
      });

      const parts = [
        usdNum > 0 ? money(usdNum, "USD") : null,
        zwgNum > 0 ? money(zwgNum, "ZWG") : null,
      ].filter(Boolean);

      toast({
        title: "Salary updated",
        description: `${employee.name}'s monthly package is now ${parts.join(" + ")}.`,
        variant: "success",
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
      title={employee?.currentSalary ? "Adjust salary" : "Set salary package"}
      sub={
        employee
          ? `${employee.name} · ${employee.jobTitle || employee.position || "Employee"}`
          : "Manage pay package"
      }
      width={520}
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
            disabled={busy || !hasValidAmount}
            onClick={handleSave}
          >
            Save salary
          </Button>
        </>
      }
    >
      <DrawerSection title="Base pay and currency">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Field label="Pay currencies" htmlFor="comp-mode">
            <Select
              id="comp-mode"
              value={payMode}
              onChange={(e) => setPayMode(e.target.value as PayMode)}
            >
              <option value="USD">US dollars (USD) only</option>
              <option value="ZWG">Zimbabwe Gold (ZWG / ZiG) only</option>
              <option value="SPLIT">Split currency (USD + ZWG / ZiG)</option>
            </Select>
          </Field>

          <div className="field-row">
            {payMode !== "ZWG" ? (
              <Field label="Monthly USD amount" htmlFor="comp-usd">
                <Input
                  id="comp-usd"
                  type="number"
                  step="0.01"
                  min="0"
                  className="font-mono"
                  placeholder="1500.00"
                  value={usdAmount}
                  onChange={(e) => setUsdAmount(e.target.value)}
                  autoFocus
                />
              </Field>
            ) : null}

            {payMode !== "USD" ? (
              <Field label="Monthly ZWG (ZiG) amount" htmlFor="comp-zwg">
                <Input
                  id="comp-zwg"
                  type="number"
                  step="0.01"
                  min="0"
                  className="font-mono"
                  placeholder="25000.00"
                  value={zwgAmount}
                  onChange={(e) => setZwgAmount(e.target.value)}
                />
              </Field>
            ) : null}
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
              help="Auto-populate base amount from a standard role template."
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
                    {tmpl.name} · {money(Number(tmpl.baseAmount) || 0, tmpl.currency || "USD")}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          <Field
            label="Reason for adjustment"
            htmlFor="comp-notes"
            help="Internal audit note for the salary record."
            optional
          >
            <Input
              id="comp-notes"
              placeholder="Annual review, promotion, or currency split update"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        </div>
      </DrawerSection>

      {usdPreview ? (
        <DrawerSection title="Estimated USD statutory preview">
          <DrawerRow label="Gross USD base">
            <span className="mono">{money(usdPreview.base, "USD")}</span>
          </DrawerRow>
          <DrawerRow label="Employee NSSA (4.5%)">
            <span className="mono muted">−{money(usdPreview.nssaEmployee, "USD")}</span>
          </DrawerRow>
          <DrawerRow label="Estimated PAYE & AIDS levy">
            <span className="mono muted">−{money(usdPreview.paye, "USD")}</span>
          </DrawerRow>
          <DrawerRow label="Estimated USD net take-home">
            <span className="mono" style={{ fontWeight: 600 }}>
              {money(usdPreview.estimatedNet, "USD")}
            </span>
          </DrawerRow>
          <DrawerRow label="Estimated USD company cost">
            <span className="mono" style={{ fontWeight: 600 }}>
              {money(usdPreview.totalEmployerCost, "USD")}
            </span>
          </DrawerRow>
        </DrawerSection>
      ) : null}

      {zwgNum > 0 ? (
        <DrawerSection title="ZWG (ZiG) component">
          <DrawerRow label="Gross ZWG base">
            <span className="mono">{money(zwgNum, "ZWG")}</span>
          </DrawerRow>
          <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            Taxed on the ZWG PAYE table with a single shared NSSA ceiling when payroll runs.
          </p>
        </DrawerSection>
      ) : null}
    </Drawer>
  );
}
