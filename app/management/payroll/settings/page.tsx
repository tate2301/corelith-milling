"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button, Check, Empty, Field, Icon, Input, Select } from "@/components/core";
import { KitPage, OwnsChrome } from "@/components/management/ui";
import { ManagementShell } from "@/components/settings/management-shell";
import { useToast } from "@/components/ui/use-toast";
import { ApiError, fetchJson, getApiErrorMessage } from "@/lib/api-client";

type PayrollConfig = {
  id: string;
  name: string;
  payrollCycle: "MONTHLY" | "FORTNIGHTLY";
  cashDisbursementOnly: boolean;
  autoGeneratePayrollPeriods: boolean;
  periodGenerationHorizon: number;
};

const KEY = ["payroll-config"] as const;

export default function PayrollSettingsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: KEY,
    queryFn: () => fetchJson<PayrollConfig>("/api/payroll/config"),
  });

  const [cycle, setCycle] = React.useState<"MONTHLY" | "FORTNIGHTLY">("MONTHLY");
  const [cashOnly, setCashOnly] = React.useState(false);
  const [autoPeriods, setAutoPeriods] = React.useState(true);
  const [horizon, setHorizon] = React.useState("3");

  React.useEffect(() => {
    if (!query.data) return;
    setCycle(query.data.payrollCycle ?? "MONTHLY");
    setCashOnly(Boolean(query.data.cashDisbursementOnly));
    setAutoPeriods(query.data.autoGeneratePayrollPeriods ?? true);
    setHorizon(String(query.data.periodGenerationHorizon ?? 3));
  }, [query.data]);

  const parsedHorizon = Math.max(1, Math.min(12, Number(horizon) || 1));

  const isDirty = Boolean(
    query.data &&
      (cycle !== (query.data.payrollCycle ?? "MONTHLY") ||
        cashOnly !== Boolean(query.data.cashDisbursementOnly) ||
        autoPeriods !== (query.data.autoGeneratePayrollPeriods ?? true) ||
        parsedHorizon !== (query.data.periodGenerationHorizon ?? 3)),
  );

  const save = useMutation({
    mutationFn: () =>
      fetchJson<PayrollConfig>("/api/payroll/config", {
        method: "PATCH",
        body: JSON.stringify({
          payrollCycle: cycle,
          cashDisbursementOnly: cashOnly,
          autoGeneratePayrollPeriods: autoPeriods,
          periodGenerationHorizon: parsedHorizon,
        }),
      }),
    onSuccess: () => {
      toast({
        title: "Saved",
        description: "Upcoming pay runs will use these settings.",
        variant: "success",
      });
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
    onError: (err) => {
      toast({
        title: "Could not save settings",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  let body: React.ReactNode;

  if (query.isError) {
    const refused = query.error instanceof ApiError && query.error.status === 403;
    body = (
      <KitPage title="Payroll settings" mark={<Icon name="payments" />}>
        <Empty
          icon={refused ? "lock" : "warn"}
          title={
            refused
              ? "Only the owner or a payroll manager can change payroll settings"
              : "Payroll settings did not load"
          }
          action={
            refused ? null : (
              <Button icon="history" onClick={() => void query.refetch()}>
                Try again
              </Button>
            )
          }
        >
          {getApiErrorMessage(query.error, "Check the connection and try again.")}
        </Empty>
      </KitPage>
    );
  } else if (!query.data) {
    body = (
      <KitPage title="Payroll settings" mark={<Icon name="payments" />}>
        <div aria-busy="true" aria-label="Loading payroll settings" style={{ display: "grid", gap: 16 }}>
          <div className="skeleton" style={{ height: 56, maxWidth: 720 }} />
          <div className="skeleton" style={{ height: 280 }} />
        </div>
      </KitPage>
    );
  } else {
    const cycleWord = cycle === "FORTNIGHTLY" ? "fortnightly" : "monthly";
    body = (
      <KitPage
        title="Payroll settings"
        mark={<Icon name="payments" />}
        actions={
          <Button
            variant="primary"
            icon="check"
            shortcut="Ctrl S"
            busy={save.isPending}
            disabled={save.isPending || !isDirty}
            onClick={() => save.mutate()}
          >
            Save changes
          </Button>
        }
      >
        <div className="finding" style={{ padding: 0 }}>
          <p className="lede-figure">
            Payroll runs {cycleWord}
            {autoPeriods
              ? `, opening periods ${parsedHorizon} ${parsedHorizon === 1 ? "month" : "months"} ahead.`
              : ", with periods opened manually."}
            <span className="q">
              {" "}
              {cashOnly
                ? "Disbursements are restricted to cash envelopes."
                : "Bank transfers, mobile money, and cash payouts are enabled."}
            </span>
          </p>
        </div>

        <div className="form-sec">
          <header>
            <h2>Pay schedule</h2>
            <p>How often payroll runs and how far ahead periods are opened.</p>
          </header>
          <div className="body">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <Field label="Standard pay cycle" htmlFor="ps-cycle">
                <Select
                  id="ps-cycle"
                  value={cycle}
                  disabled={save.isPending}
                  onChange={(e) => setCycle(e.target.value as "MONTHLY" | "FORTNIGHTLY")}
                >
                  <option value="MONTHLY">Monthly (End of month)</option>
                  <option value="FORTNIGHTLY">Fortnightly (Every 2 weeks)</option>
                </Select>
              </Field>
              <Field
                label="Period generation horizon"
                htmlFor="ps-horizon"
                help="Months ahead to open automatically (1 to 12)."
              >
                <Input
                  id="ps-horizon"
                  inputMode="numeric"
                  value={horizon}
                  disabled={save.isPending}
                  onChange={(e) => setHorizon(e.target.value.replace(/\D/g, ""))}
                />
              </Field>
            </div>
            <Check
              checked={autoPeriods}
              disabled={save.isPending}
              onCheckedChange={setAutoPeriods}
              label="Auto-generate payroll periods so attendance and overtime accumulate ahead of payday"
            />
          </div>
        </div>

        <div className="form-sec">
          <header>
            <h2>Disbursements</h2>
            <p>Which payout channels are allowed when releasing net salaries.</p>
          </header>
          <div className="body">
            <Check
              checked={cashOnly}
              disabled={save.isPending}
              onCheckedChange={setCashOnly}
              label="Enforce cash-only disbursements (restrict payouts to cash envelopes with custodian sign-off)"
            />
          </div>
        </div>
      </KitPage>
    );
  }

  return (
    <ManagementShell>
      <OwnsChrome>{body}</OwnsChrome>
    </ManagementShell>
  );
}
