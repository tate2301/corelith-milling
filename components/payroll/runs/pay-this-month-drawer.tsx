"use client";

import * as React from "react";
import { format } from "date-fns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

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
    [periods]
  );

  const [selectedPeriodId, setSelectedPeriodId] = React.useState<string>(
    initialPeriodId || openPeriods[0]?.id || periods[0]?.id || ""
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
    () => periods.find((p) => p.id === selectedPeriodId) || openPeriods[0] || periods[0],
    [periods, selectedPeriodId, openPeriods]
  );

  // Fetch active employees
  const { data: employeesData, isLoading: isLoadingEmployees } = useQuery({
    queryKey: ["employees", "active-payroll"],
    queryFn: () => fetchEmployees({ active: true, limit: 200 }),
    enabled: open,
  });

  // Fetch active compensation profiles
  const { data: compensationData, isLoading: isLoadingProfiles } = useQuery({
    queryKey: ["compensation-profiles", "active-payroll"],
    queryFn: () => fetchCompensationProfiles({ status: "ACTIVE", limit: 200 }),
    enabled: open,
  });

  const employees = React.useMemo(() => employeesData?.data ?? [], [employeesData]);
  const profiles = React.useMemo(() => compensationData?.data ?? [], [compensationData]);

  // Map employee compensation
  const profileMap = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const p of profiles) {
      if (p.status === "ACTIVE") {
        map.set(p.employeeId, p.baseAmount);
      }
    }
    return map;
  }, [profiles]);

  // Projections
  const projection = React.useMemo(() => {
    let totalGross = 0;
    let totalEmployeeNssa = 0;
    let totalEmployerNssa = 0;
    let totalZimdef = 0;
    let totalStandardsLevy = 0;

    const unconfiguredEmployees: Array<{ id: string; name: string; code: string }> = [];
    const missingPaymentDetails: Array<{ id: string; name: string; code: string }> = [];

    for (const emp of employees) {
      const base = profileMap.get(emp.id) ?? (emp.fixedSalary ? Number(emp.fixedSalary) : 0);

      if (base <= 0) {
        unconfiguredEmployees.push({ id: emp.id, name: emp.name, code: emp.employeeId });
      } else {
        totalGross += base;
        // Statutory estimates for Zimbabwe
        const nssa = Math.min(base * 0.045, 31.5);
        totalEmployeeNssa += nssa;
        totalEmployerNssa += nssa;
        totalZimdef += base * 0.01;
        totalStandardsLevy += base * 0.005;
      }

      const hasBank = Boolean(emp.bankAccountNumber && emp.bankAccountNumber.trim());
      const hasMobile = Boolean(emp.mobileMoneyNumber && emp.mobileMoneyNumber.trim());
      if (!hasBank && !hasMobile) {
        missingPaymentDetails.push({ id: emp.id, name: emp.name, code: emp.employeeId });
      }
    }

    const totalEmployerStatutory = totalEmployerNssa + totalZimdef + totalStandardsLevy;
    const totalCompanyCost = totalGross + totalEmployerStatutory;
    // Approximated net after employee NSSA (excluding individual progressive PAYE bands for top-level projection)
    const estNetPay = Math.max(0, totalGross - totalEmployeeNssa);

    return {
      headcount: employees.length,
      configuredCount: employees.length - unconfiguredEmployees.length,
      totalGross,
      totalEmployeeNssa,
      totalEmployerNssa,
      totalZimdef,
      totalStandardsLevy,
      totalEmployerStatutory,
      totalCompanyCost,
      estNetPay,
      unconfiguredEmployees,
      missingPaymentDetails,
    };
  }, [employees, profileMap]);

  // Mutation to generate run
  const generateRunMutation = useMutation({
    mutationFn: async (periodId: string) => {
      const res = await fetchJson<{ id: string }>(
        `/api/payroll/periods/${periodId}/generate-run`,
        {
          method: "POST",
          body: JSON.stringify({
            notes: notes || undefined,
            overwriteDraft: true,
          }),
        }
      );
      return res;
    },
    onSuccess: (run) => {
      toast({
        title: "Payroll run generated",
        description: `Run ready for review.`,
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
            Generate & review run
          </Button>
        </>
      }
    >
      {/* PERIOD SELECTION */}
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
                  {p.periodKey} (due {p.dueDate ? format(new Date(p.dueDate), "d MMM yyyy") : "no date"})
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
              <span className="font-mono text-sm">
                {selectedPeriod.startDate ? format(new Date(selectedPeriod.startDate), "d MMM yyyy") : "—"} to{" "}
                {selectedPeriod.endDate ? format(new Date(selectedPeriod.endDate), "d MMM yyyy") : "—"}
              </span>
            </DrawerRow>
            <DrawerRow label="Pay cycle">
              <span className="text-sm capitalize">{selectedPeriod.cycle.toLowerCase()}</span>
            </DrawerRow>
            <DrawerRow label="Period status">
              <span className="text-sm">{selectedPeriod.status}</span>
            </DrawerRow>
          </>
        ) : null}
      </DrawerSection>

      {/* PROJECTED HR COST SUMMARY */}
      <DrawerSection title="Projected HR cost">
        <div className="space-y-2 rounded-md border border-[var(--color-border-subtle)] bg-[var(--color-surface-sunken)] p-3">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--color-border-subtle)]">
            <span className="text-sm text-[var(--color-text-subtle)]">Active staff</span>
            <span className="text-sm font-semibold font-mono">
              {isLoadingData ? "..." : `${projection.headcount} employees`}
            </span>
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-[var(--color-text-subtle)]">Gross basic pay</span>
            <span className="font-mono">
              ${projection.totalGross.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-[var(--color-text-subtle)]">Employer NSSA (4.5% capped)</span>
            <span className="font-mono">
              +${projection.totalEmployerNssa.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-[var(--color-text-subtle)]">Employer ZIMDEF & levies (1.5%)</span>
            <span className="font-mono">
              +${(projection.totalZimdef + projection.totalStandardsLevy).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--color-border-subtle)] text-sm font-medium">
            <span className="text-[var(--color-text-normal)]">Total employer statutory</span>
            <span className="font-mono">
              ${projection.totalEmployerStatutory.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--color-border-strong)] text-base font-semibold">
            <span className="text-[var(--color-text-strong)]">Total company cost</span>
            <span className="font-mono text-[var(--color-primary)]">
              ${projection.totalCompanyCost.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>
      </DrawerSection>

      {/* PAYOUT READINESS */}
      <DrawerSection title="Payout readiness">
        <div className="space-y-3">
          {/* Missing Compensation Check */}
          {projection.unconfiguredEmployees.length > 0 ? (
            <div className="rounded-md border border-[var(--color-border-warning)] bg-[var(--color-surface-warning-subtle)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[var(--color-text-warning)]">
                  Missing compensation ({projection.unconfiguredEmployees.length})
                </span>
                <span className="text-sm font-mono text-[var(--color-text-subtle)]">
                  {projection.configuredCount}/{projection.headcount} ready
                </span>
              </div>
              <p className="mt-1 text-sm text-[var(--color-text-subtle)]">
                The following active employees do not have a salary profile:
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {projection.unconfiguredEmployees.slice(0, 4).map((emp) => (
                  <span
                    key={emp.id}
                    className="inline-flex items-center rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-2 py-0.5 text-sm font-mono"
                  >
                    {emp.name} ({emp.code})
                  </span>
                ))}
                {projection.unconfiguredEmployees.length > 4 ? (
                  <span className="text-sm text-[var(--color-text-subtle)] self-center">
                    +{projection.unconfiguredEmployees.length - 4} more
                  </span>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-md border border-[var(--color-border-success)] bg-[var(--color-surface-success-subtle)] p-3">
              <span className="text-sm font-medium text-[var(--color-text-success)]">
                All {projection.headcount} active employees have salaries configured.
              </span>
            </div>
          )}

          {/* Missing Banking / Mobile Check */}
          {projection.missingPaymentDetails.length > 0 ? (
            <div className="rounded-md border border-[var(--color-border-subtle)] bg-[var(--color-surface-sunken)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[var(--color-text-normal)]">
                  Missing banking/mobile details ({projection.missingPaymentDetails.length})
                </span>
              </div>
              <p className="mt-1 text-sm text-[var(--color-text-subtle)]">
                Disbursements will require cash or account update for these employees:
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {projection.missingPaymentDetails.slice(0, 4).map((emp) => (
                  <span
                    key={emp.id}
                    className="inline-flex items-center rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-2 py-0.5 text-sm font-mono"
                  >
                    {emp.name} ({emp.code})
                  </span>
                ))}
                {projection.missingPaymentDetails.length > 4 ? (
                  <span className="text-sm text-[var(--color-text-subtle)] self-center">
                    +{projection.missingPaymentDetails.length - 4} more
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </DrawerSection>

      {/* RUN NOTES */}
      <DrawerSection title="Run notes">
        <Field label="Notes or memo" htmlFor="pay-month-notes" optional>
          <Input
            id="pay-month-notes"
            placeholder="e.g. Regular monthly salary run"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </DrawerSection>
    </Drawer>
  );
}
