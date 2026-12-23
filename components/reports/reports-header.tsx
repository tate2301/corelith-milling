"use client";

import * as React from "react";
import { ButtonLink } from "@/components/core";

export type ReportsHeaderActionsProps = {
  className?: string;
};

/**
 * Explore and Build buttons on Reports (TR-slots Rule 7, TR-destinations):
 * "Tools are linked, not listed (Explore and Build open from Reports and records)."
 */
export function ReportsHeaderActions({ className }: ReportsHeaderActionsProps) {
  return (
    <div
      className={className}
      style={{ display: "inline-flex", gap: "var(--space-2, 6px)", alignItems: "center" }}
    >
      <ButtonLink href="/explore" icon="explore" variant="default">
        Explore
      </ButtonLink>
      <ButtonLink href="/build" icon="docs" variant="default">
        Build
      </ButtonLink>
    </div>
  );
}
