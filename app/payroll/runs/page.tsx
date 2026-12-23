"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Payroll › Pay runs: drawn by ListFrame from `payroll-runs`. */
export default function PayrollRunsPage() {
  return (
    <Suspense>
      <ListFrame source="payroll-runs" title="Pay runs" />
    </Suspense>
  );
}
