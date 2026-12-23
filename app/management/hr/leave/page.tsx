"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BooksError, BooksLoading } from "@/components/books/books-state";
import {
  BkEmpty,
  BkFinding,
  BkPage,
  BkScroll,
  BkTabs,
  BkTools,
  None,
  St,
  Worksheet,
  type WsColumn,
} from "@/components/books/ui";
import {
  Button,
  Check,
  Drawer,
  Field,
  Icon,
  Input,
  Select,
  Switch,
} from "@/components/core";
import { KitPage, OwnsChrome } from "@/components/management/ui";
import { HolidaysContent } from "@/components/people/leave/holidays-content";
import { ManagementShell } from "@/components/settings/management-shell";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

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
  isActive?: boolean;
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
  const [search, setSearch] = React.useState("");
  const [holidayAddTick, setHolidayAddTick] = React.useState(0);

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LeaveType | null>(null);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [entitlement, setEntitlement] = React.useState("22");
  const [accrual, setAccrual] = React.useState("ANNUAL_GRANT");
  const [isPaid, setIsPaid] = React.useState(true);
  const [docAfter, setDocAfter] = React.useState("");
  const [note, setNote] = React.useState("");
  const [isActive, setIsActive] = React.useState(true);

  const query = useQuery({
    queryKey: ["people", "leave-types"],
    queryFn: () => fetchJson<{ types: LeaveType[] }>("/api/people/leave/types"),
  });
  const types = React.useMemo(() => query.data?.types ?? [], [query.data]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? types.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.code.toLowerCase().includes(q) ||
            (t.policyNote ?? "").toLowerCase().includes(q),
        )
      : types;
  }, [types, search]);

  const openNew = () => {
    setEditing(null);
    setCode("");
    setName("");
    setEntitlement("22");
    setAccrual("ANNUAL_GRANT");
    setIsPaid(true);
    setDocAfter("");
    setNote("");
    setIsActive(true);
    setDrawerOpen(true);
  };

  const openEdit = (row: LeaveType) => {
    setEditing(row);
    setCode(row.code);
    setName(row.name);
    setEntitlement(String(row.defaultEntitlement));
    setAccrual(row.accrualMethod);
    setIsPaid(row.isPaid);
    setDocAfter(row.requiresDocumentAfterDays != null ? String(row.requiresDocumentAfterDays) : "");
    setNote(row.policyNote ?? "");
    setIsActive(row.isActive ?? true);
    setDrawerOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editing) {
        return fetchJson("/api/people/leave/types", {
          method: "PATCH",
          body: JSON.stringify({
            id: editing.id,
            name: name.trim(),
            defaultEntitlement: parseFloat(entitlement) || 0,
            accrualMethod: accrual,
            isPaid,
            requiresDocumentAfterDays: docAfter ? parseInt(docAfter, 10) : null,
            policyNote: note.trim() || null,
            isActive,
          }),
        });
      }
      return fetchJson("/api/people/leave/types", {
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
      });
    },
    onSuccess: () => {
      toast({
        title: editing ? "Leave policy updated" : "Leave policy added",
        variant: "success",
      });
      setDrawerOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["people", "leave-types"] });
    },
    onError: (err) => {
      toast({
        title: "Could not save leave policy",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const paidCount = types.filter((item) => item.isPaid).length;

  const columns: Array<WsColumn<LeaveType>> = [
    {
      key: "name",
      head: "Policy",
      cell: (item) => (
        <>
          {item.name}
          {item.policyNote ? <span className="muted"> {item.policyNote}</span> : null}
        </>
      ),
    },
    { key: "code", head: "Code", className: "mono muted", cell: (item) => item.code },
    {
      key: "accrual",
      head: "Accrual",
      className: "muted",
      cell: (item) =>
        ACCRUAL_LABEL[item.accrualMethod] ??
        item.accrualMethod.replace(/_/g, " ").toLowerCase(),
    },
    {
      key: "doc",
      head: "Documentation",
      className: "muted",
      cell: (item) =>
        item.requiresDocumentAfterDays ? (
          `After ${item.requiresDocumentAfterDays} days`
        ) : (
          <None />
        ),
    },
    {
      key: "entitlement",
      head: "Entitlement",
      right: true,
      className: "mono",
      cell: (item) => `${item.defaultEntitlement} days / yr`,
    },
    {
      key: "paid",
      head: "Pay",
      cell: (item) => (
        <St tone={item.isPaid ? "done" : "void"}>{item.isPaid ? "Paid" : "Unpaid"}</St>
      ),
    },
  ];

  const body = (
    <KitPage
      title="Leave and holidays"
      mark={<Icon name="calendar" />}
      flush
      actions={
        tab === "types" ? (
          <Button variant="primary" icon="plus" shortcut="N" onClick={openNew}>
            New leave policy
          </Button>
        ) : (
          <Button
            variant="primary"
            icon="plus"
            shortcut="N"
            onClick={() => setHolidayAddTick((n) => n + 1)}
          >
            Add a holiday
          </Button>
        )
      }
    >
      <BkPage screen="leave-management" scroll={false}>
        <BkFinding
          fact={
            types.length === 0
              ? "No leave policies configured yet."
              : `${types.length} leave ${types.length === 1 ? "policy" : "policies"} configured, ${paidCount} paid.`
          }
          rest="Click any row to edit entitlements, accrual rules, or public holidays."
        />

        <BkTabs
          label="Leave and holiday views"
          value={tab}
          onChange={(next) => setTab(next as "types" | "holidays")}
          items={[
            { value: "types", label: "Leave policies", count: types.length, icon: "docs" },
            { value: "holidays", label: "Public holidays", icon: "calendar" },
          ]}
        />

        {tab === "types" ? (
          <>
            <BkTools
              find="Search policies"
              query={search}
              onFind={setSearch}
              count={filtered.length}
            />
            <BkScroll>
              {query.isLoading ? (
                <BooksLoading />
              ) : query.isError ? (
                <BooksError
                  what="Leave policies"
                  error={query.error}
                  onRetry={() => void query.refetch()}
                />
              ) : (
                <Worksheet
                  label="leave policies"
                  rows={filtered}
                  rowKey={(item) => item.id}
                  columns={columns}
                  onOpen={openEdit}
                  empty={
                    <BkEmpty action={<Button onClick={openNew}>New leave policy</Button>}>
                      No leave policies configured.
                    </BkEmpty>
                  }
                />
              )}
            </BkScroll>
          </>
        ) : (
          <HolidaysContent embedded addTrigger={holidayAddTick} />
        )}
      </BkPage>
    </KitPage>
  );

  return (
    <ManagementShell>
      <OwnsChrome>{body}</OwnsChrome>

      <Drawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title={editing ? `Edit ${editing.name}` : "New leave policy"}
        sub="Define entitlement, accrual, and documentation rules."
        footer={
          <>
            <Button onClick={() => setDrawerOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={saveMutation.isPending}
              disabled={(!editing && !code.trim()) || !name.trim() || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {editing ? "Save changes" : "Create policy"}
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "16px 24px" }}>
          <div className="field-row">
            <Field label="Code" htmlFor="lp-code">
              <Input
                id="lp-code"
                className="font-mono"
                placeholder="STUDY"
                value={code}
                disabled={Boolean(editing)}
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
          <div className="field-row">
            <Field label="Days per year" htmlFor="lp-days">
              <Input
                id="lp-days"
                inputMode="decimal"
                className="font-mono"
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
          {editing ? (
            <Switch checked={isActive} onCheckedChange={setIsActive} label="Policy active" />
          ) : null}
        </div>
      </Drawer>
    </ManagementShell>
  );
}
