"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Payroll › Periods: drawn by ListFrame from `payroll-periods` with atomic bulk delete. */
export default function PayrollPeriodsPage() {
  return (
    <Suspense>
      <ListFrame source="payroll-periods" title="Periods" />
    </Suspense>
  );
}
