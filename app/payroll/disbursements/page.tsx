"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Payroll › Disbursements: drawn by ListFrame from `payroll-disbursements`. */
export default function PayrollDisbursementsPage() {
  return (
    <Suspense>
      <ListFrame source="payroll-disbursements" title="Disbursements" />
    </Suspense>
  );
}
