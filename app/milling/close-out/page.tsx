import "@/components/list-frame/list-frame.css";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Awaiting close (Grandmeal spec), drawn by ListFrame from `milling-awaiting-close`: accounting only. */
export default function Page() {
  return (
    <Suspense>
      <ListFrame source="milling-awaiting-close" title="Awaiting close" />
    </Suspense>
  );
}
