"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ManagementShell } from "@/components/settings/management-shell";
import { HolidaysContent } from "@/components/people/leave/holidays-content";
import {
  Button,
  Drawer,
  DrawerSection,
  Field,
  Input,
  Select,
} from "@/components/core";
import { BooksLoading } from "@/components/books/books-state";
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
};

export default function LeaveManagementPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState<"types" | "holidays">("types");

  // Drawer state
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [entitlement, setEntitlement] = React.useState("22");
  const [accrual, setAccrual] = React.useState("ANNUAL_GRANT");
  const [isPaid, setIsPaid] = React.useState(true);
  const [docAfter, setDocAfter] = React.useState("");
  const [note, setNote] = React.useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["people", "leave-types"],
    queryFn: () => fetchJson<{ types: LeaveType[] }>("/api/people/leave/types"),
  });
  const types = data?.types ?? [];

  const createTypeMutation = useMutation({
    mutationFn: async () => {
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
      toast({ title: "Leave type created", variant: "success" });
      setDrawerOpen(false);
      setCode("");
      setName("");
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["people", "leave-types"] });
    },
    onError: (err) => {
      toast({
        title: "Could not create leave type",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  return (
    <ManagementShell
      title="Leave & holidays"
      actions={
        tab === "types" ? (
          <Button variant="primary" onClick={() => setDrawerOpen(true)}>
            New leave policy
          </Button>
        ) : null
      }
    >
      <div className="p-6 max-w-5xl space-y-6">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Leave policies & public holidays
          </h1>
          <p className="text-sm text-muted-foreground">
            Configure statutory and company leave entitlements, carryover caps, and public holiday calendars.
          </p>
        </header>

        <div className="flex border-b border-border space-x-6">
          <button
            type="button"
            className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
              tab === "types"
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setTab("types")}
          >
            Leave policies ({types.length})
          </button>
          <button
            type="button"
            className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
              tab === "holidays"
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setTab("holidays")}
          >
            Public holidays
          </button>
        </div>

        {tab === "types" ? (
          isLoading ? (
            <BooksLoading />
          ) : types.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
              No leave policies configured.
            </div>
          ) : (
            <div className="border rounded-md divide-y divide-border">
              {types.map((item) => (
                <div key={item.id} className="p-4 flex items-center justify-between">
                  <div className="space-y-1">
                    <div className="font-medium text-foreground flex items-center gap-2">
                      <span>{item.name}</span>
                      <span className="font-mono text-sm text-muted-foreground">({item.code})</span>
                      <span
                        className={`px-1.5 py-0.5 text-sm font-semibold rounded ${
                          item.isPaid
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {item.isPaid ? "Paid" : "Unpaid"}
                      </span>
                    </div>
                    {item.policyNote && (
                      <p className="text-sm text-muted-foreground">{item.policyNote}</p>
                    )}
                    <div className="text-sm text-muted-foreground flex gap-2">
                      <span>{item.accrualMethod.replace(/_/g, " ").toLowerCase()}</span>
                      <span>·</span>
                      <span>
                        {item.requiresDocumentAfterDays
                          ? `Medical doc required after ${item.requiresDocumentAfterDays} days`
                          : "No document required"}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-sm font-semibold text-foreground">
                      {item.defaultEntitlement} days / year
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <HolidaysContent embedded />
        )}
      </div>

      <Drawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title="New leave policy"
        sub="Define entitlement and rules for a leave type"
      >
        <div className="space-y-4 p-4">
          <DrawerSection title="Policy details">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Policy code">
                <Input
                  placeholder="e.g. STUDY"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </Field>
              <Field label="Policy name">
                <Input
                  placeholder="e.g. Study Leave"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Days entitlement">
                <Input
                  type="number"
                  value={entitlement}
                  onChange={(e) => setEntitlement(e.target.value)}
                />
              </Field>
              <Field label="Accrual method">
                <Select value={accrual} onChange={(e) => setAccrual(e.target.value)}>
                  <option value="ANNUAL_GRANT">Annual grant (all at once)</option>
                  <option value="MONTHLY_ACCRUAL">Monthly accrual</option>
                  <option value="ANNIVERSARY_GRANT">Anniversary grant</option>
                  <option value="UNLIMITED">Unlimited</option>
                </Select>
              </Field>
            </div>
            <Field label="Medical document required after (days)" optional>
              <Input
                type="number"
                placeholder="e.g. 2"
                value={docAfter}
                onChange={(e) => setDocAfter(e.target.value)}
              />
            </Field>
            <Field label="Policy note" optional>
              <Input
                placeholder="e.g. Subject to management approval and exam timetable"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                className="rounded border-border text-primary"
                checked={isPaid}
                onChange={(e) => setIsPaid(e.target.checked)}
              />
              <span className="text-sm text-foreground">Paid leave</span>
            </label>
          </DrawerSection>
          <div className="pt-4 flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => createTypeMutation.mutate()}
              disabled={!code.trim() || !name.trim() || createTypeMutation.isPending}
            >
              {createTypeMutation.isPending ? "Creating..." : "Create policy"}
            </Button>
          </div>
        </div>
      </Drawer>
    </ManagementShell>
  );
}
