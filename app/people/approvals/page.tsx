"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Workforce › Incidents › Approvals log: drawn by ListFrame from `hr-approvals`. */
export default function WorkforceApprovalsPage() {
  return (
    <Suspense>
      <ListFrame source="hr-approvals" title="Approvals log" />
    </Suspense>
  );
}
