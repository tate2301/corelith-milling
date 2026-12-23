"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Workforce › Time and attendance › Time off: drawn by ListFrame from `hr-leave-requests`. */
export default function WorkforceLeavePage() {
  return (
    <Suspense>
      <ListFrame source="hr-leave-requests" title="Time off" />
    </Suspense>
  );
}
