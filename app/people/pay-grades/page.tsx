"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Workforce › Staff › Pay grades: drawn by ListFrame from `hr-pay-grades`. */
export default function WorkforcePayGradesPage() {
  return (
    <Suspense>
      <ListFrame source="hr-pay-grades" title="Pay grades" />
    </Suspense>
  );
}
