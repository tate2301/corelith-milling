"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A record section's heading: its name, how many there are, and its verbs at
 * the far end — the primary one last, in the brand.
 *
 * Every section of a record opens with one, so moving from Money to Files to
 * People is the same page with different rows rather than eight layouts.
 */
export function TabHeading({
  title,
  count,
  actions,
  level = 1,
  className,
}: {
  title: string;
  count?: number | null;
  actions?: ReactNode;
  /** 2 for a second table on the same section ("Quotes, invoices and receipts"). */
  level?: 1 | 2;
  className?: string;
}) {
  const Heading = level === 1 ? "h2" : "h3";
  return (
    <div className={cn("rec-pgh", level === 2 && "is-sub", className)}>
      <Heading className="rec-pgh-t">
        {title}
        {typeof count === "number" ? <span className="rec-chip">{count}</span> : null}
      </Heading>
      {actions ? <div className="rec-pgh-a">{actions}</div> : null}
    </div>
  );
}

/** Nothing here yet: what would be here, and the one way to add the first. */
export function TabEmpty({
  icon,
  title,
  action,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="rec-es">
      <span className="rec-es-i" aria-hidden="true">
        {icon}
      </span>
      <b>{title}</b>
      {action}
    </div>
  );
}

/** A row that heads a group in a section's table: "Customer 1", "To do 2". */
export function TabGroupRow({ label, count, columns }: { label: string; count: number; columns: number }) {
  return (
    <tr className="rec-tt-g">
      <th colSpan={columns} scope="colgroup">
        {label}
        <span className="rec-chip">{count}</span>
      </th>
    </tr>
  );
}
