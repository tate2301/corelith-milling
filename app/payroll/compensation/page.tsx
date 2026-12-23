"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Payroll › Compensation: drawn by ListFrame from `payroll-compensation`. */
export default function PayrollCompensationPage() {
  return (
    <Suspense>
      <ListFrame source="payroll-compensation" title="Compensation" />
    </Suspense>
  );
}
