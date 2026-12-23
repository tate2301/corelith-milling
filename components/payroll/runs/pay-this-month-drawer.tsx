"use client";

import * as React from "react";
import { format } from "date-fns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { BkNote, St } from "@/components/books/ui";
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
import {
  fetchCompensationProfiles,
  fetchEmployees,
  type PayrollPeriodRecord,
} from "@/lib/api";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

interface PayThisMonthDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  periods: PayrollPeriodRecord[];
  initialPeriodId?: string;
  onRunCreated?: (runId: string) => void;
}

function parseMonthlyAmount(raw: unknown): number {
  if (raw == null) return 0;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === "string") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }
  if (typeof raw === "object" && "monthlyAmount" in raw) {
    const n = Number((raw as { monthlyAmount?: unknown }).monthlyAmount);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function formatMoney(amount: number, currency = "USD"): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency.toUpperCase() === "USD" ? `$${formatted}` : `${currency.toUpperCase()} ${formatted}`;
}

export function PayThisMonthDrawer({
  open,
  onOpenChange,
  periods,
  initialPeriodId,
  onRunCreated,
}: PayThisMonthDrawerProps) {
  const { toast } = useToast();
  const router = useRouter();
  const queryClient = useQueryClient();

  const openPeriods = React.useMemo(
    () => periods.filter((p) => p.status !== "CLOSED"),
    [periods],
  );

  const [selectedPeriodId, setSelectedPeriodId] = React.useState<string>(
    initialPeriodId || openPeriods[0]?.id || periods[0]?.id || "",
  );
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (initialPeriodId) {
      setSelectedPeriodId(initialPeriodId);
    } else if (openPeriods.length > 0 && !selectedPeriodId) {
      setSelectedPeriodId(openPeriods[0]!.id);
    }
  }, [initialPeriodId, openPeriods, selectedPeriodId]);

  const selectedPeriod = React.useMemo(
    () =>
      periods.find((p) => p.id === selectedPeriodId) ||
      openPeriods[0] ||
      periods[0],
    [periods, selectedPeriodId, openPeriods],
  );

  const { data: employeesData, isLoading: isLoadingEmployees } = useQuery({
    queryKey: ["employees", "active-payroll"],
    queryFn: () => fetchEmployees({ active: true, limit: 200 }),
    enabled: open,
  });

  const { data: compensationData, isLoading: isLoadingProfiles } = useQuery({
    queryKey: ["compensation-profiles", "active-payroll"],
    queryFn: () => fetchCompensationProfiles({ status: "ACTIVE", limit: 200 }),
    enabled: open,
  });

  const employees = React.useMemo(
    () => employeesData?.data ?? [],
    [employeesData],
  );
  const profiles = React.useMemo(
    () => compensationData?.data ?? [],
    [compensationData],
  );

  const profilesByEmployee = React.useMemo(() => {
    const map = new Map<string, Array<{ currency: string; amount: number }>>();
    for (const p of profiles) {
      if (p.status !== "ACTIVE") continue;
      const amt = Number(p.baseAmount);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      const curr = (p.currency || "USD").toUpperCase() === "ZIG" ? "ZWG" : (p.currency || "USD").toUpperCase();
      const list = map.get(p.employeeId) ?? [];
      if (!list.some((item) => item.currency === curr)) {
        list.push({ currency: curr, amount: amt });
      }
      map.set(p.employeeId, list);
    }
    return map;
  }, [profiles]);

  const projection = React.useMemo(() => {
    let usdGross = 0;
    let usdEmployerNssa = 0;
    let usdLevies = 0;
    let zwgGross = 0;
    let zwgLevies = 0;

    const unconfiguredEmployees: Array<{ id: string; name: string; code: string }> = [];
    const missingPaymentDetails: Array<{ id: string; name: string; code: string }> = [];

    for (const emp of employees) {
      const slices = profilesByEmployee.get(emp.id) ?? [];
      const fallbackAmt = parseMonthlyAmount(emp.fixedSalary);
      const fallbackCurr =
        typeof emp.fixedSalary === "object" && emp.fixedSalary !== null && "currency" in emp.fixedSalary
          ? String((emp.fixedSalary as { currency?: string }).currency || emp.defaultCurrency || "USD").toUpperCase()
          : (emp.defaultCurrency || "USD").toUpperCase();

      const effectiveSlices =
        slices.length > 0
          ? slices
          : fallbackAmt > 0
            ? [{ currency: fallbackCurr === "ZIG" ? "ZWG" : fallbackCurr, amount: fallbackAmt }]
            : [];

      if (effectiveSlices.length === 0) {
        unconfiguredEmployees.push({
          id: emp.id,
          name: emp.name,
          code: emp.employeeId,
        });
      } else {
        for (const s of effectiveSlices) {
          if (s.currency === "ZWG") {
            zwgGross += s.amount;
            zwgLevies += s.amount * 0.015;
          } else {
            usdGross += s.amount;
            usdEmployerNssa += Math.min(s.amount * 0.045, 31.5);
            usdLevies += s.amount * 0.015;
          }
        }
      }

      const hasBank = Boolean(emp.bankAccountNumber && emp.bankAccountNumber.trim());
      const hasMobile = Boolean(emp.mobileMoneyNumber && emp.mobileMoneyNumber.trim());
      if (!hasBank && !hasMobile) {
        missingPaymentDetails.push({
          id: emp.id,
          name: emp.name,
          code: emp.employeeId,
        });
      }
    }

    const usdEmployerStatutory = usdEmployerNssa + usdLevies;
    const usdCompanyCost = usdGross + usdEmployerStatutory;
    const zwgCompanyCost = zwgGross + zwgLevies;

    return {
      headcount: employees.length,
      configuredCount: employees.length - unconfiguredEmployees.length,
      usdGross,
      usdEmployerNssa,
      usdLevies,
      usdEmployerStatutory,
      usdCompanyCost,
      zwgGross,
      zwgLevies,
      zwgCompanyCost,
      unconfiguredEmployees,
      missingPaymentDetails,
    };
  }, [employees, profilesByEmployee]);

  const generateRunMutation = useMutation({
    mutationFn: async (periodId: string) => {
      return fetchJson<{ id: string }>(
        `/api/payroll/periods/${periodId}/generate-run`,
        {
          method: "POST",
          body: JSON.stringify({
            notes: notes || undefined,
            overwriteDraft: true,
          }),
        },
      );
    },
    onSuccess: (run) => {
      toast({
        title: "Payroll run generated",
        description: "Run ready for review.",
      });
      void queryClient.invalidateQueries({ queryKey: ["payroll-runs"] });
      void queryClient.invalidateQueries({ queryKey: ["payroll-periods"] });
      onOpenChange(false);
      setNotes("");

      if (run?.id) {
        if (onRunCreated) {
          onRunCreated(run.id);
        } else {
          router.push(`/payroll/runs/${run.id}`);
        }
      }
    },
    onError: (err) => {
      toast({
        title: "Unable to generate run",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const isLoadingData = isLoadingEmployees || isLoadingProfiles;

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="Pay people for this month"
      sub="Review projected costs, verify readiness, and generate this month's payroll run."
      width={540}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            icon="check"
            shortcut="Ctrl ↵"
            busy={generateRunMutation.isPending}
            disabled={!selectedPeriod?.id || isLoadingData}
            onClick={() => {
              if (selectedPeriod?.id) {
                generateRunMutation.mutate(selectedPeriod.id);
              }
            }}
          >
            Generate and review run
          </Button>
        </>
      }
    >
      <DrawerSection title="Pay period">
        <Field label="Payroll period" htmlFor="pay-month-period">
          <Select
            id="pay-month-period"
            value={selectedPeriod?.id || ""}
            onChange={(e) => setSelectedPeriodId(e.target.value)}
          >
            {openPeriods.length > 0 ? (
              openPeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.periodKey} (due{" "}
                  {p.dueDate
                    ? format(new Date(p.dueDate), "d MMM yyyy")
                    : "no date"}
                  )
                </option>
              ))
            ) : periods.length > 0 ? (
              periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.periodKey} ({p.status.toLowerCase()})
                </option>
              ))
            ) : (
              <option value="">No payroll periods configured</option>
            )}
          </Select>
        </Field>

        {selectedPeriod ? (
          <>
            <DrawerRow label="Coverage dates">
              <span className="mono">
                {selectedPeriod.startDate
                  ? format(new Date(selectedPeriod.startDate), "d MMM yyyy")
                  : "—"}{" "}
                to{" "}
                {selectedPeriod.endDate
                  ? format(new Date(selectedPeriod.endDate), "d MMM yyyy")
                  : "—"}
              </span>
            </DrawerRow>
            <DrawerRow label="Pay cycle">
              <span style={{ textTransform: "capitalize" }}>
                {selectedPeriod.cycle.toLowerCase()}
              </span>
            </DrawerRow>
            <DrawerRow label="Period status">{selectedPeriod.status}</DrawerRow>
          </>
        ) : null}
      </DrawerSection>

      <DrawerSection title="Projected payroll cost">
        <DrawerRow label="Active staff">
          <span className="mono">
            {isLoadingData
              ? "Loading..."
              : `${projection.configuredCount} of ${projection.headcount} salaried`}
          </span>
        </DrawerRow>
        {projection.usdGross > 0 || projection.zwgGross === 0 ? (
          <>
            <DrawerRow label="USD gross basic pay">
              <span className="mono">{formatMoney(projection.usdGross, "USD")}</span>
            </DrawerRow>
            <DrawerRow label="USD employer NSSA (4.5% capped)">
              <span className="mono">+{formatMoney(projection.usdEmployerNssa, "USD")}</span>
            </DrawerRow>
            <DrawerRow label="USD employer ZIMDEF & SDL (1.5%)">
              <span className="mono">+{formatMoney(projection.usdLevies, "USD")}</span>
            </DrawerRow>
            <DrawerRow label="USD total company cost">
              <span className="mono" style={{ fontWeight: 600 }}>
                {formatMoney(projection.usdCompanyCost, "USD")}
              </span>
            </DrawerRow>
          </>
        ) : null}
        {projection.zwgGross > 0 ? (
          <>
            <DrawerRow label="ZWG (ZiG) gross basic pay">
              <span className="mono">{formatMoney(projection.zwgGross, "ZWG")}</span>
            </DrawerRow>
            <DrawerRow label="ZWG employer ZIMDEF & SDL (1.5%)">
              <span className="mono">+{formatMoney(projection.zwgLevies, "ZWG")}</span>
            </DrawerRow>
            <DrawerRow label="ZWG total company cost">
              <span className="mono" style={{ fontWeight: 600 }}>
                {formatMoney(projection.zwgCompanyCost, "ZWG")}
              </span>
            </DrawerRow>
          </>
        ) : null}
      </DrawerSection>

      <DrawerSection title="Payout readiness">
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {projection.unconfiguredEmployees.length > 0 ? (
            <BkNote tone="warn" icon="warn">
              <b>
                {projection.unconfiguredEmployees.length}{" "}
                {projection.unconfiguredEmployees.length === 1
                  ? "employee has"
                  : "employees have"}{" "}
                no salary configured.
              </b>{" "}
              {projection.unconfiguredEmployees
                .slice(0, 4)
                .map((e) => `${e.name} (${e.code})`)
                .join(", ")}
              {projection.unconfiguredEmployees.length > 4
                ? ` and ${projection.unconfiguredEmployees.length - 4} more`
                : ""}
              .
            </BkNote>
          ) : (
            <DrawerRow label="Salary profiles">
              <St tone="done">
                All {projection.headcount} active employees configured
              </St>
            </DrawerRow>
          )}

          {projection.missingPaymentDetails.length > 0 ? (
            <BkNote tone="warn" icon="warn">
              <b>
                {projection.missingPaymentDetails.length}{" "}
                {projection.missingPaymentDetails.length === 1
                  ? "employee is"
                  : "employees are"}{" "}
                on cash payout.
              </b>{" "}
              No bank or mobile money account on file for{" "}
              {projection.missingPaymentDetails
                .slice(0, 4)
                .map((e) => `${e.name} (${e.code})`)
                .join(", ")}
              {projection.missingPaymentDetails.length > 4
                ? ` and ${projection.missingPaymentDetails.length - 4} more`
                : ""}
              .
            </BkNote>
          ) : null}
        </div>
      </DrawerSection>

      <DrawerSection title="Run notes">
        <Field label="Notes or memo" htmlFor="pay-month-notes" optional>
          <Input
            id="pay-month-notes"
            placeholder="Regular monthly salary run"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </DrawerSection>
    </Drawer>
  );
}
