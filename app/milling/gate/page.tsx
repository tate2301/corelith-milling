import "@/components/list-frame/list-frame.css";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** The gate (Grandmeal spec, Stage 3): security approves trucks out and back in. */
export default function MillGatePage() {
  return (
    <Suspense>
      <ListFrame source="milling-gate" title="Gate" />
    </Suspense>
  );
}
