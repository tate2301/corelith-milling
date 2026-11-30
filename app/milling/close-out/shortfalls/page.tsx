import "@/components/list-frame/list-frame.css";

import { Suspense } from "react";

import { ListFrame } from "@/components/list-frame/list-frame";

/** Shortfalls and returns (Grandmeal spec), drawn by ListFrame from `milling-shortfalls`: accounting only. */
export default function Page() {
  return (
    <Suspense>
      <ListFrame source="milling-shortfalls" title="Shortfalls and returns" />
    </Suspense>
  );
}
