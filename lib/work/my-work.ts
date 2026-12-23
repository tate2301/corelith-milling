import type { Prisma, PrismaClient } from "@prisma/client";

import { CRM_TASK_TYPE_LABELS } from "@/lib/crm/tasks";
import { toLogDate } from "@/lib/crm/daily-log";
import { listWaiting, type WaitingItem } from "@/lib/retail/approvals/waiting";
import type { SessionLike } from "@/lib/retail/permission-matrix";
import { vaneOperations } from "@/lib/vane/actions/engine";
import { findOperation } from "@/lib/operations/registry";
import { vaneActionSchema } from "@/lib/vane/panel";
import { audienceFilter, FOR_YOU } from "@/lib/vane/status";
import { notStopped, stoppedTopics } from "@/lib/vane/topics";

import type { WorkRow, WorkTab, WorkView } from "./view";

export { WORK_TABS, WORK_TAB_LABELS, workTabFrom } from "./view";
export type { WorkTab, WorkView, WorkRow } from "./view";

/**
 * My work (/work): the one list of what needs this person — their tasks, what
 * waits for their yes, today's daily report, and what Vane found for them
 * (WK-mywork; TR-destinations, "Always").
 *
 * Server-only: this reads the database through each source's own gate — the
 * waiting list runs only the providers the caller may approve under, Vane only
 * the cards addressed to them, the tasks and reports only their own. The
 * client-safe shape it returns lives in `view.ts`; the page feeds it to
 * `components/work/work-list.tsx`.
 */

export type WorkWho = {
  companyId: string;
  userId: string;
  role?: string | null;
  /** The session the retail permission matrix asks of; synthesized from the role when absent. */
  session?: SessionLike;
  now?: Date;
};

/** The client My work reads: each source's tables, and the audit chain the decision engine shares. */
export type WorkDb = Pick<
  PrismaClient,
  "crmTask" | "crmDailyReport" | "vaneItem" | "vaneAction" | "vaneTopicStop" | "approvalAction"
> &
  Pick<Prisma.TransactionClient, "platformAuditEvent">;

type Db = WorkDb;

/** Start and end of the local day containing `now`, as the task queues read it (`lib/crm/tasks`). */
function dayBounds(now: Date): { start: Date; end: Date } {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

/** "Tue", "Today": the day a date falls on, as the list says it. */
const dayLabel = (date: Date, now: Date) => {
  const one = (value: Date) => value.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return date.toDateString() === now.toDateString() ? "today" : one(date);
};

const URGENT_AFTER_HOURS = 24;

/** An approval's age in whole hours; past a day it is urgent. */
const hoursSince = (iso: string, now: Date) => Math.floor((now.getTime() - new Date(iso).getTime()) / 3_600_000);

/** The words Decided says: what was decided, as "Approved a pay run". */
const ACTION_WORDS: Record<string, string> = {
  CREATE: "Created",
  SUBMIT: "Submitted",
  APPROVE: "Approved",
  REJECT: "Rejected",
  ADJUST: "Adjusted",
};

const TARGET_WORDS: Record<string, string> = {
  PAYROLL_RUN: "a pay run",
  DISBURSEMENT_BATCH: "a payout batch",
  ADJUSTMENT_ENTRY: "a pay adjustment",
  COMPENSATION_PROFILE: "a compensation profile",
  COMPENSATION_RULE: "a compensation rule",
  GOLD_SHIFT_ALLOCATION: "a shift allocation",
  DISCIPLINARY_ACTION: "a disciplinary action",
  SETTLEMENT_INTAKE: "a settlement intake",
  SETTLEMENT_RUN: "a settlement run",
  SETTLEMENT_BATCH: "a settlement batch",
  LEAVE_REQUEST: "a leave request",
};

const targetWord = (type: string) =>
  TARGET_WORDS[type] ?? `a ${type.toLowerCase().replace(/_/g, " ")}`;

function taskRow(
  task: {
    id: string;
    title: string;
    type: string;
    dueAt: Date;
    hasDueTime: boolean;
  },
  now: Date,
): WorkRow {
  return {
    key: `task-${task.id}`,
    source: "task",
    title: task.title,
    detail: `${CRM_TASK_TYPE_LABELS[task.type as keyof typeof CRM_TASK_TYPE_LABELS] ?? "Task"}, due ${dayLabel(task.dueAt, now)}${task.hasDueTime ? ` at ${task.dueAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}` : ""}`,
    at: task.dueAt.toISOString(),
    href: `/crm/tasks/${task.id}`,
    action: { label: "Open", href: `/crm/tasks/${task.id}` },
    // Overdue is the urgent thing on this list: a count over it goes red.
    urgent: task.dueAt < now,
  };
}

/** A waiting approval, as the list words it: the reference bold, the rest as the line. */
function waitingRow(item: WaitingItem, now: Date): WorkRow {
  const detail = item.text.replace(item.ref, "").replace(/^,\s*/, "");
  return {
    key: `approval-${item.key}`,
    source: "approval",
    title: item.ref,
    detail,
    at: item.since,
    href: item.href,
    action: { label: "Review", href: item.href },
    urgent: hoursSince(item.since, now) >= URGENT_AFTER_HOURS,
  };
}

/** Vane's action button, as the row's act: where the person does it. */
function vaneAction(value: unknown): WorkRow["action"] {
  const parsed = vaneActionSchema.safeParse(value);
  if (!parsed.success) return null;
  return { label: parsed.data.label, href: parsed.data.target };
}

function vaneRow(item: {
  id: string;
  headline: string;
  body: string;
  action: unknown;
  createdAt: Date;
}): WorkRow {
  return {
    key: `vane-${item.id}`,
    source: "vane",
    title: item.headline,
    detail: item.body,
    at: item.createdAt.toISOString(),
    href: "/vane",
    action: vaneAction(item.action),
    urgent: false,
  };
}

function reportRow(report: {
  id: string;
  reportDate: Date;
  sentAt: Date | null;
  generatedAt: Date;
}): WorkRow {
  const day = report.reportDate.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  return {
    key: `report-${report.id}`,
    source: "report",
    title: `Daily report for ${day} is ready`,
    detail: report.sentAt ? "Sent to management" : "Needs your sign-off",
    at: report.generatedAt.toISOString(),
    href: "/crm/daily-reports",
    action: { label: report.sentAt ? "Open" : "Review", href: "/crm/daily-reports" },
    urgent: false,
  };
}

function decidedRow(row: {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  actedAt: Date;
  actedBy: { name: string } | null;
}): WorkRow {
  const action = ACTION_WORDS[row.action] ?? row.action.toLowerCase();
  return {
    key: `decided-${row.id}`,
    source: "decided",
    title: `${action} ${targetWord(row.entityType)}`,
    detail: row.actedBy ? `By ${row.actedBy.name}` : "",
    at: row.actedAt.toISOString(),
    href: null,
    action: null,
    urgent: false,
  };
}

/**
 * What makes a Vane action high-stakes (WK-vane): it moves money, it changes
 * who may do what, or it reaches someone outside the business. Those queue in
 * My work's approvals; a "change" action stays on its card, where the
 * morning brief put it.
 */
const HIGH_STAKES_RISK = new Set(["money", "access", "send"]);

/**
 * Vane's proposed actions that wait on this person's yes, oldest first: only
 * the high-stakes ones (money, permissions, external commitments), and only
 * those on cards addressed to them — the same audience the cards show to.
 * The fields a person may change are the diff: what Vane proposed, per input,
 * on the card they review.
 */
async function vaneWaiting(
  db: Db,
  who: { companyId: string; userId: string; role?: string | null },
  stopped: Awaited<ReturnType<typeof stoppedTopics>>,
  now: Date,
): Promise<WorkRow[]> {
  const rows = await db.vaneAction.findMany({
    where: {
      companyId: who.companyId,
      status: "PROPOSED",
      item: {
        companyId: who.companyId,
        status: "OPEN",
        kind: { in: FOR_YOU },
        ...audienceFilter(who.userId, who.role),
        ...notStopped(stopped),
      },
    },
    orderBy: { createdAt: "asc" },
    take: 10,
    select: { id: true, kind: true, title: true, createdAt: true },
  });
  const registry = vaneOperations();
  return rows
    .flatMap((row) => {
      const action = findOperation(row.kind, registry);
      if (!action || !HIGH_STAKES_RISK.has(action.risk)) return [];
      return [
        {
          key: `vane-action-${row.id}`,
          source: "vane" as const,
          title: row.title,
          detail: `Vane proposed this. It runs on your approval, with the changes you make to it.`,
          at: row.createdAt.toISOString(),
          href: `/vane`,
          action: { label: "Approve", href: `/vane` },
          urgent: hoursSince(row.createdAt.toISOString(), now) >= URGENT_AFTER_HOURS,
        } satisfies WorkRow,
      ];
    });
}

/** My work for one person: every source read once, each with its own gate. */
export async function myWork(db: Db, who: WorkWho, tab: WorkTab = "inbox"): Promise<WorkView> {
  const now = who.now ?? new Date();
  const { companyId, userId, role } = who;
  const { end } = dayBounds(now);
  const stopped = await stoppedTopics(db, { companyId, userId });

  const [tasks, waiting, vaneItems, vaneActions, todayReport, reports, decidedRows, openTaskCount, unsentReportCount, decidedCount] =
    await Promise.all([
      db.crmTask.findMany({
        where: { companyId, assignedToId: userId, status: "OPEN" },
        orderBy: [{ dueAt: "asc" }, { priority: "desc" }],
        take: 50,
      }),
      listWaiting({ companyId, userId, session: who.session ?? { user: { role } }, now }),
      db.vaneItem.findMany({
        where: {
          companyId,
          status: "OPEN",
          kind: { in: FOR_YOU },
          ...audienceFilter(userId, role),
          ...notStopped(stopped),
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, headline: true, body: true, action: true, createdAt: true },
      }),
      // Vane's high-stakes proposals that wait on this person's yes (P8-03):
      // money, permissions and external commitments queue with the approvals.
      vaneWaiting(db, { companyId, userId, role }, stopped, now),
      // Today's report: needs sign-off until it has gone to management.
      db.crmDailyReport.findFirst({
        where: { companyId, userId, reportDate: toLogDate(now) },
        orderBy: { generatedAt: "desc" },
      }),
      db.crmDailyReport.findMany({
        where: { companyId, userId },
        orderBy: [{ reportDate: "desc" }, { generatedAt: "desc" }],
        take: 14,
      }),
      db.approvalAction.findMany({
        where: { companyId },
        orderBy: { actedAt: "desc" },
        take: 20,
        include: { actedBy: { select: { name: true } } },
      }),
      db.crmTask.count({ where: { companyId, assignedToId: userId, status: "OPEN" } }),
      db.crmDailyReport.count({ where: { companyId, userId, sentAt: null } }),
      db.approvalAction.count({ where: { companyId } }),
    ]);

  const needsYou = [...vaneActions, ...waiting.items.map((item) => waitingRow(item, now))];
  const vaneFound = vaneItems.map(vaneRow);
  // "Today" deliberately includes anything already overdue — a task from last
  // week is still today's problem (lib/crm/tasks, the TODAY queue).
  const dueTasks = tasks.filter((task) => task.dueAt < end);
  const today: WorkRow[] = [
    ...dueTasks.map((task) => taskRow(task, now)),
    ...(todayReport && !todayReport.sentAt ? [reportRow(todayReport)] : []),
  ];

  return {
    tab,
    counts: {
      inbox: needsYou.length + waiting.more + vaneFound.length + today.length,
      tasks: openTaskCount,
      // Approvals counts what waits for this person's yes, Vane's high-stakes
      // proposals included, plus the waiting list's own "more".
      approvals: needsYou.length + waiting.more,
      reports: unsentReportCount,
      decided: decidedCount,
    },
    needsYou,
    vaneFound,
    today,
    tasks: tasks.map((task) => taskRow(task, now)),
    reports: reports.map(reportRow),
    decided: decidedRows.map(decidedRow),
  };
}