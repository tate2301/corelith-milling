"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ManagementShell } from "@/components/settings/management-shell";
import { Button, Field, Input, Select } from "@/components/core";
import { BooksLoading } from "@/components/books/books-state";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

type PayrollConfig = {
  id: string;
  name: string;
  payrollCycle: "MONTHLY" | "FORTNIGHTLY";
  cashDisbursementOnly: boolean;
  autoGeneratePayrollPeriods: boolean;
  periodGenerationHorizon: number;
};

export default function PayrollSettingsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: config, isLoading } = useQuery({
    queryKey: ["payroll-config"],
    queryFn: () => fetchJson<PayrollConfig>("/api/payroll/config"),
  });

  const [cycle, setCycle] = React.useState<"MONTHLY" | "FORTNIGHTLY">("MONTHLY");
  const [cashOnly, setCashOnly] = React.useState(false);
  const [autoPeriods, setAutoPeriods] = React.useState(true);
  const [horizon, setHorizon] = React.useState(3);

  React.useEffect(() => {
    if (config) {
      setCycle(config.payrollCycle ?? "MONTHLY");
      setCashOnly(Boolean(config.cashDisbursementOnly));
      setAutoPeriods(config.autoGeneratePayrollPeriods ?? true);
      setHorizon(config.periodGenerationHorizon ?? 3);
    }
  }, [config]);

  const updateMutation = useMutation({
    mutationFn: async () => {
      return fetchJson<PayrollConfig>("/api/payroll/config", {
        method: "PATCH",
        body: JSON.stringify({
          payrollCycle: cycle,
          cashDisbursementOnly: cashOnly,
          autoGeneratePayrollPeriods: autoPeriods,
          periodGenerationHorizon: Number(horizon),
        }),
      });
    },
    onSuccess: () => {
      toast({ title: "Payroll settings saved", variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["payroll-config"] });
    },
    onError: (err) => {
      toast({
        title: "Could not save settings",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  return (
    <ManagementShell
      title="Payroll settings"
      actions={
        <Button
          variant="primary"
          onClick={() => updateMutation.mutate()}
          disabled={updateMutation.isPending || isLoading}
        >
          {updateMutation.isPending ? "Saving..." : "Save changes"}
        </Button>
      }
    >
      <div className="max-w-2xl p-6 space-y-8">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Payroll configuration
          </h1>
          <p className="text-sm text-muted-foreground">
            Default pay cycle schedule, period generation horizon, and disbursement rules.
          </p>
        </header>

        {isLoading ? (
          <BooksLoading />
        ) : (
          <div className="space-y-6 divide-y divide-border">
            <div className="space-y-4 pt-2">
              <h2 className="text-base font-medium text-foreground">Pay schedule</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Standard pay cycle">
                  <Select
                    value={cycle}
                    onChange={(e) => setCycle(e.target.value as "MONTHLY" | "FORTNIGHTLY")}
                  >
                    <option value="MONTHLY">Monthly (End of month)</option>
                    <option value="FORTNIGHTLY">Fortnightly (Every 2 weeks)</option>
                  </Select>
                </Field>

                <Field label="Period generation horizon (months)">
                  <Input
                    type="number"
                    min={1}
                    max={12}
                    value={horizon}
                    onChange={(e) => setHorizon(Math.max(1, Math.min(12, Number(e.target.value))))}
                  />
                </Field>
              </div>

              <label className="flex items-start gap-3 cursor-pointer pt-2">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-border text-primary focus:ring-primary"
                  checked={autoPeriods}
                  onChange={(e) => setAutoPeriods(e.target.checked)}
                />
                <div className="space-y-0.5">
                  <span className="text-sm font-medium text-foreground">
                    Auto-generate payroll periods
                  </span>
                  <p className="text-sm text-muted-foreground">
                    Automatically open upcoming calendar pay periods in advance so attendance and overtime accumulate.
                  </p>
                </div>
              </label>
            </div>

            <div className="space-y-4 pt-6">
              <h2 className="text-base font-medium text-foreground">Disbursement controls</h2>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-border text-primary focus:ring-primary"
                  checked={cashOnly}
                  onChange={(e) => setCashOnly(e.target.checked)}
                />
                <div className="space-y-0.5">
                  <span className="text-sm font-medium text-foreground">
                    Enforce cash-only disbursements
                  </span>
                  <p className="text-sm text-muted-foreground">
                    Restrict salary payout batches strictly to cash envelopes with custodian sign-off. When unchecked, bank transfers and mobile money payouts are permitted.
                  </p>
                </div>
              </label>
            </div>
          </div>
        )}
      </div>
    </ManagementShell>
  );
}
