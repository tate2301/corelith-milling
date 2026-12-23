"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";

import { RecordFrame } from "@/components/record-frame/record-frame";
import { incidentKind } from "@/lib/hr/record-kinds";

/** Workforce › Incidents › Incident record: drawn on core's flagship RecordFrame. */
export default function IncidentRecordPage() {
  return (
    <Suspense>
      <Record />
    </Suspense>
  );
}

function Record() {
  const params = useParams<{ id: string }>();
  return <RecordFrame kind={incidentKind} id={params?.id ?? ""} />;
}
