"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Workforce › Incidents: drawn by ListFrame from `hr-incidents`. */
export default function WorkforceIncidentsPage() {
  return (
    <Suspense>
      <ListFrame source="hr-incidents" title="Incidents" />
    </Suspense>
  );
}
