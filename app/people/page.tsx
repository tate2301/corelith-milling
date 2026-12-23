"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Workforce › Staff directory: drawn by ListFrame from `hr-employees`. */
export default function StaffDirectoryPage() {
  return (
    <Suspense>
      <ListFrame source="hr-employees" title="Staff" />
    </Suspense>
  );
}
