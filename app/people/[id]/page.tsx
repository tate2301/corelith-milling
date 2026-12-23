"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";

import { RecordFrame } from "@/components/record-frame/record-frame";
import { employeeKind } from "@/lib/hr/record-kinds";

/** Workforce › Staff › Employee record: drawn on core's flagship RecordFrame. */
export default function EmployeeRecordPage() {
  return (
    <Suspense>
      <Record />
    </Suspense>
  );
}

function Record() {
  const params = useParams<{ id: string }>();
  return <RecordFrame kind={employeeKind} id={params?.id ?? ""} />;
}
