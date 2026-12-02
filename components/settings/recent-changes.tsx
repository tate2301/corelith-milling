import Link from "next/link";

import type { ActivityLogEntry } from "@/lib/activity/api";

/**
 * Recent changes (SE-home): who did what, when — the workspace's own trail,
 * newest first, a few rows with All activity behind them. The rows say the
 * person's name, the summary in the log's own words, and the day — Today for
 * today, Yesterday for the day before, the weekday and date after that.
 */
export function RecentChanges({ entries }: { entries: ActivityLogEntry[] }) {
  if (entries.length === 0) return null;
  const now = new Date();
  const dayOf = (iso: string) => {
    const at = new Date(iso);
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const day = 24 * 60 * 60 * 1000;
    if (at.getTime() >= start) return "Today";
    if (at.getTime() >= start - day) return "Yesterday";
    return at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  };

  return (
    <section aria-labelledby="management-recent-changes" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="management-recent-changes" className="text-base font-semibold tracking-tight">
          Recent changes
        </h2>
        <Link className="text-sm underline underline-offset-2" href="/activity">
          All activity
        </Link>
      </div>
      <ul className="space-y-2">
        {entries.map((entry) => (
          <li key={entry.id} className="text-sm">
            <span className="font-medium">{entry.actor?.name ?? "Someone"}</span>{" "}
            <span className="text-muted-foreground">{entry.summary.toLowerCase()}</span>{" "}
            <span className="font-mono text-sm text-muted-foreground">{dayOf(entry.createdAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
