"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Workforce › Staff › Departments: drawn by ListFrame from `hr-departments`. */
export default function WorkforceDepartmentsPage() {
  return (
    <Suspense>
      <ListFrame source="hr-departments" title="Departments" />
    </Suspense>
  );
}
