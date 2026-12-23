import Link from "next/link";

import type { NeedsYouItem } from "@/lib/settings/needs-you";

/**
 * Needs you (SE-home): the actionable list at the top of the Management
 * home — what will not wait, with its action. Empty is quiet: a workspace
 * with nothing waiting draws no band.
 */
export function NeedsYou({ items }: { items: NeedsYouItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="management-needs-you" className="space-y-3">
      <div className="flex items-baseline gap-2">
        <h2 id="management-needs-you" className="text-base font-semibold tracking-tight">
          Needs you
        </h2>
        <span className="font-mono text-sm">{items.length}</span>
      </div>
      <ul className="divide-y overflow-hidden rounded-lg border">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{item.title}</p>
              <p className="text-sm text-muted-foreground">{item.detail}</p>
            </div>
            <Link
              className="shrink-0 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
              href={item.action.href}
            >
              {item.action.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
