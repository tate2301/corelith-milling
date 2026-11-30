import "@/components/list-frame/list-frame.css";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** The audit log, drawn by ListFrame from `milling-audit`: owner and accounting only. */
export default function Page() {
  return (
    <Suspense>
      <ListFrame source="milling-audit" title="Audit log" />
    </Suspense>
  );
}
