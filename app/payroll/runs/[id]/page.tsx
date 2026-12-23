"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { RecordFrame } from "@/components/record-frame/record-frame";
import { PreCloseChecklistDrawer } from "@/components/payroll/runs/pre-close-checklist-drawer";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { payrollRunKind } from "@/lib/hr/record-kinds";

/** Payroll › Pay runs › Run record: drawn on core's flagship RecordFrame with pre-close checklist. */
export default function PayrollRunRecordPage() {
  return (
    <React.Suspense>
      <Record />
    </React.Suspense>
  );
}

function Record() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [checkOpen, setCheckOpen] = React.useState(false);

  const submit = useMutation({
    mutationFn: () => fetchJson(`/api/payroll/runs/${id}/submit`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "Payroll run submitted for approval", variant: "success" });
      setCheckOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["payroll-run", id] });
      void queryClient.invalidateQueries({ queryKey: ["list"] });
      void queryClient.invalidateQueries({ queryKey: ["payroll"] });
    },
    onError: (err) => toast({ title: getApiErrorMessage(err), variant: "destructive" }),
  });

  return (
    <RecordFrame
      kind={payrollRunKind}
      id={id}
      onEvent={(event) => {
        if (event === "preclose") setCheckOpen(true);
      }}
    >
      <PreCloseChecklistDrawer
        runId={checkOpen ? id : null}
        open={checkOpen}
        onOpenChange={setCheckOpen}
        onSubmit={() => submit.mutate()}
        isSubmitting={submit.isPending}
      />
    </RecordFrame>
  );
}
