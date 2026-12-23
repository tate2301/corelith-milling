"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";

import { RecordFrame } from "@/components/record-frame/record-frame";
import { payrollPeriodKind } from "@/lib/hr/record-kinds";

/** Payroll › Periods › Period record: drawn on core's flagship RecordFrame. */
export default function PayrollPeriodRecordPage() {
  return (
    <Suspense>
      <Record />
    </Suspense>
  );
}

function Record() {
  const params = useParams<{ id: string }>();
  return <RecordFrame kind={payrollPeriodKind} id={params?.id ?? ""} />;
}
