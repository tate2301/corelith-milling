"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Workforce › Time and attendance › Attendance: drawn by ListFrame from `hr-attendance`. */
export default function WorkforceAttendancePage() {
  return (
    <Suspense>
      <ListFrame source="hr-attendance" title="Attendance" />
    </Suspense>
  );
}
