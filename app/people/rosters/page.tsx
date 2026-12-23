"use client";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Workforce › Time and attendance › Rosters: drawn by ListFrame from `hr-rosters`. */
export default function WorkforceRostersPage() {
  return (
    <Suspense>
      <ListFrame source="hr-rosters" title="Rosters" />
    </Suspense>
  );
}
