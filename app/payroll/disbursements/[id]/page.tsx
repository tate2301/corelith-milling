"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";

import { RecordFrame } from "@/components/record-frame/record-frame";
import { disbursementBatchKind } from "@/lib/hr/record-kinds";

/** Payroll › Disbursements › Batch record: drawn on core's flagship RecordFrame. */
export default function DisbursementBatchRecordPage() {
  return (
    <Suspense>
      <Record />
    </Suspense>
  );
}

function Record() {
  const params = useParams<{ id: string }>();
  return <RecordFrame kind={disbursementBatchKind} id={params?.id ?? ""} />;
}
