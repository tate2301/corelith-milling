"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BkTabs } from "@/components/books/ui";
import {
  Button,
  Check,
  Drawer,
  Empty,
  Field,
  Icon,
  Input,
  Select,
  TableFoot,
  TableShell,
} from "@/components/core";
import { KitPage, OwnsChrome } from "@/components/management/ui";
import { HolidaysContent } from "@/components/people/leave/holidays-content";
import { ManagementShell } from "@/components/settings/management-shell";
import { useToast } from "@/components/ui/use-toast";
import { ApiError, fetchJson, getApiErrorMessage } from "@/lib/api-client";

type LeaveType = {
  id: string;
  code: string;
  name: string;
  unit: string;
  accrualMethod: string;
  defaultEntitlement: number;
  isPaid: boolean;
  requiresDocumentAfterDays: number | null;
  policyNote: string | null;
};

const ACCRUAL_LABEL: Record<string, string> = {
  ANNUAL_GRANT: "Annual grant",
  MONTHLY_ACCRUAL: "Monthly accrual",
  ANNIVERSARY_GRANT: "Anniversary grant",
  UNLIMITED: "Unlimited",
};

export default function LeaveManagementPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState<"types" | "holidays">("types");

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [entitlement, setEntitlement] = React.useState("22");
  const [accrual, setAccrual] = React.useState("ANNUAL_GRANT");
  const [isPaid, setIsPaid] = React.useState(true);
  const [docAfter, setDocAfter] = React.useState("");
  const [note, setNote] = React.useState("");

  const query = useQuery({
    queryKey: ["people", "leave-types"],
    queryFn: () => fetchJson<{ types: LeaveType[] }>("/api/people/leave/types"),
  });
  const types = query.data?.types ?? [];

  const createTypeMutation = useMutation({
    mutationFn: () =>
      fetchJson("/api/people/leave/types", {
        method: "POST",
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          defaultEntitlement: parseFloat(entitlement) || 0,
          accrualMethod: accrual,
          isPaid,
          requiresDocumentAfterDays: docAfter ? parseInt(docAfter, 10) : null,
          policyNote: note.trim() || null,
          effectiveFrom: new Date().toISOString().slice(0, 10),
        }),
      }),
    onSuccess: () => {
      toast({ title: "Leave policy added", variant: "success" });
      setDrawerOpen(false);
      setCode("");
      setName("");
      setEntitlement("22");
      setAccrual("ANNUAL_GRANT");
      setIsPaid(true);
      setDocAfter("");
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["people", "leave-types"] });
    },
    onError: (err) => {
      toast({
        title: "Could not create leave policy",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const paidCount = types.filter((item) => item.isPaid).length;

  let body: React.ReactNode;

  if (query.isError) {
    const refused = query.error instanceof ApiError && query.error.status === 403;
    body = (
      <KitPage title="Leave and holidays" mark={<Icon name="calendar" />}>
        <Empty
          icon={refused ? "lock" : "warn"}
          title={
            refused
              ? "You do not have access to leave policies"
              : "Leave policies did not load"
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
  } else {
    body = (
      <KitPage
        title="Leave and holidays"
        mark={<Icon name="calendar" />}
        flush
        actions={
          tab === "types" ? (
            <Button
              variant="primary"
              icon="plus"
              shortcut="N"
              onClick={() => setDrawerOpen(true)}
            >
              New leave policy
            </Button>
          ) : null
        }
      >
        <div style={{ padding: "28px 24px 0" }}>
          <div className="finding" style={{ padding: 0 }}>
            <p className="lede-figure">
              {types.length === 0
                ? "No leave policies configured yet."
                : `${types.length} leave ${types.length === 1 ? "policy" : "policies"} configured, ${paidCount} paid.`}
              <span className="q">
                {" "}
                Entitlements and public holidays govern balances and payroll deductions.
              </span>
            </p>
          </div>
          <div style={{ marginTop: 16 }}>
            <BkTabs
              label="Leave and holiday views"
              value={tab}
              onChange={(next) => setTab(next as "types" | "holidays")}
              items={[
                { value: "types", label: "Leave policies", count: types.length, icon: "docs" },
                { value: "holidays", label: "Public holidays", icon: "calendar" },
              ]}
            />
          </div>
        </div>

        {tab === "types" ? (
          query.isLoading ? (
            <div style={{ padding: 24, display: "grid", gap: 12 }}>
              <div className="skeleton" style={{ height: 48 }} />
              <div className="skeleton" style={{ height: 240 }} />
            </div>
          ) : (
            <TableShell
              label="Leave policies"
              foot={
                <TableFoot
                  range={`${types.length} ${types.length === 1 ? "policy" : "policies"}`}
                />
              }
            >
              {types.length === 0 ? (
                <div className="empty" style={{ padding: "var(--space-48) var(--space-24)" }}>
                  <b>No leave policies yet</b>
                  <p className="muted">Add one with New leave policy.</p>
                </div>
              ) : (
                <table className="table" aria-label="Leave policies">
                  <colgroup>
                    <col />
                    <col style={{ width: 140 }} />
                    <col style={{ width: 160 }} />
                    <col style={{ width: 170 }} />
                    <col style={{ width: 140 }} />
                    <col style={{ width: 100 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="fill">Policy</th>
                      <th>Code</th>
                      <th>Accrual</th>
                      <th>Documentation</th>
                      <th className="num">Entitlement</th>
                      <th>Pay</th>
                    </tr>
                  </thead>
                  <tbody>
                    {types.map((item) => (
                      <tr key={item.id}>
                        <td className="fill truncate">
                          <span className="cell-lead">{item.name}</span>
                          {item.policyNote ? (
                            <span
                              className="sub"
                              style={{ display: "block", fontSize: 12, color: "var(--color-muted)" }}
                            >
                              {item.policyNote}
                            </span>
                          ) : null}
                        </td>
                        <td className="mono muted">{item.code}</td>
                        <td className="muted">
                          {ACCRUAL_LABEL[item.accrualMethod] ??
                            item.accrualMethod.replace(/_/g, " ").toLowerCase()}
                        </td>
                        <td className="muted">
                          {item.requiresDocumentAfterDays
                            ? `After ${item.requiresDocumentAfterDays} days`
                            : "None"}
                        </td>
                        <td className="num mono">{item.defaultEntitlement} days / yr</td>
                        <td>
                          <span
                            className={item.isPaid ? "status status-success" : "status"}
                            style={item.isPaid ? undefined : { color: "var(--color-muted)" }}
                          >
                            {item.isPaid ? "Paid" : "Unpaid"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </TableShell>
          )
        ) : (
          <HolidaysContent embedded />
        )}
      </KitPage>
    );
  }

  return (
    <ManagementShell>
      <OwnsChrome>{body}</OwnsChrome>
      <Drawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title="New leave policy"
        sub="Define entitlement and accrual rules for a leave type."
        footer={
          <>
            <Button onClick={() => setDrawerOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={createTypeMutation.isPending}
              disabled={!code.trim() || !name.trim() || createTypeMutation.isPending}
              onClick={() => createTypeMutation.mutate()}
            >
              Create policy
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "16px 24px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 12 }}>
            <Field label="Code" htmlFor="lp-code">
              <Input
                id="lp-code"
                className="font-mono"
                placeholder="STUDY"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <Field label="Name" htmlFor="lp-name">
              <Input
                id="lp-name"
                placeholder="Study leave"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 12 }}>
            <Field label="Days per year" htmlFor="lp-days">
              <Input
                id="lp-days"
                inputMode="decimal"
                value={entitlement}
                onChange={(e) => setEntitlement(e.target.value.replace(/[^\d.]/g, ""))}
              />
            </Field>
            <Field label="Accrual method" htmlFor="lp-accrual">
              <Select id="lp-accrual" value={accrual} onChange={(e) => setAccrual(e.target.value)}>
                <option value="ANNUAL_GRANT">Annual grant (all at once)</option>
                <option value="MONTHLY_ACCRUAL">Monthly accrual</option>
                <option value="ANNIVERSARY_GRANT">Anniversary grant</option>
                <option value="UNLIMITED">Unlimited</option>
              </Select>
            </Field>
          </div>
          <Field
            label="Medical document required after (days)"
            htmlFor="lp-doc"
            optional
            help="Leave blank if no supporting document is required."
          >
            <Input
              id="lp-doc"
              inputMode="numeric"
              placeholder="2"
              value={docAfter}
              onChange={(e) => setDocAfter(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <Field label="Policy note" htmlFor="lp-note" optional>
            <Input
              id="lp-note"
              placeholder="Subject to manager approval"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <Check checked={isPaid} onCheckedChange={setIsPaid} label="Paid leave" />
        </div>
      </Drawer>
    </ManagementShell>
  );
}
