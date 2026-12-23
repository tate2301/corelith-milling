"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";

import { RecordFrame } from "@/components/record-frame/record-frame";
import { rosterKind } from "@/lib/hr/record-kinds";

/** Workforce › Rosters › Roster record: drawn on core's flagship RecordFrame. */
export default function RosterRecordPage() {
  return (
    <Suspense>
      <Record />
    </Suspense>
  );
}

function Record() {
  const params = useParams<{ id: string }>();
  return <RecordFrame kind={rosterKind} id={params?.id ?? ""} />;
}
