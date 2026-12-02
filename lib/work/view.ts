/**
 * My work, the shape the page and the list draw — client-safe.
 *
 * The sidebar and `components/work/work-list.tsx` (client) read the tabs and
 * the row shape from here, so this module may not import the server's data
 * stack: `my-work.ts` (server) imports it, never the other way round, which
 * is what keeps `prisma`, Vane's action engine and `next/server` out of the
 * client bundle.
 */

export const WORK_TABS = ["inbox", "tasks", "approvals", "reports", "decided"] as const;

export type WorkTab = (typeof WORK_TABS)[number];

export const WORK_TAB_LABELS: Record<WorkTab, string> = {
  inbox: "Inbox",
  tasks: "Tasks",
  approvals: "Approvals",
  reports: "Daily reports",
  decided: "Decided",
};

type Query = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * The tab the page is on. `?tab=` is the canonical spelling; `?view=` is the
 * one the phase-1 stub forwarded with, and a bookmark that still carries it
 * keeps working. The stub's spellings for the pages that became tabs —
 * `daily-reports`, `reminders` — land on the tab that took them in.
 */
const TAB_BY_SPELLING: Record<string, WorkTab> = {
  inbox: "inbox",
  tasks: "tasks",
  approvals: "approvals",
  reports: "reports",
  daily: "reports",
  "daily-reports": "reports",
  reminders: "tasks",
  decided: "decided",
};

export function workTabFrom(search: Query): WorkTab {
  const tab = first(search.tab) ?? first(search.view);
  return TAB_BY_SPELLING[tab ?? ""] ?? "inbox";
}

export type WorkSource = "task" | "approval" | "report" | "vane" | "decided";

/** One row of the list: a bold lead, a muted line, when, and where the act is done. */
export type WorkRow = {
  key: string;
  source: WorkSource;
  title: string;
  detail: string;
  /** When it happened, or when it is due. */
  at: string;
  /** Where Open/Review goes, when it goes somewhere. */
  href: string | null;
  /** The one action on the row: a link to where the act is done. */
  action: { label: string; href: string } | null;
  /** Overdue, or otherwise needing attention now: what makes a count red. */
  urgent: boolean;
};

/** The five tabs' data: what each holds, and the counts on the tabs. */
export type WorkView = {
  /** The tab the page is on. */
  tab: WorkTab;
  /** What each tab holds, for the counts on them. */
  counts: Record<WorkTab, number>;
  /** Approvals waiting for this person's yes (the board's "Needs you"). */
  needsYou: WorkRow[];
  /** Vane's open cards for this person (the board's "Vane found"). */
  vaneFound: WorkRow[];
  /** What is due today: this person's tasks in and past due, and today's report. */
  today: WorkRow[];
  /** Every open task of this person's, soonest first. */
  tasks: WorkRow[];
  /** This person's daily reports, newest first. */
  reports: WorkRow[];
  /** What this workspace decided, newest first. */
  decided: WorkRow[];
};