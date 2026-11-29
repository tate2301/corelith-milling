"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { TabEmpty, TabGroupRow, TabHeading } from "@/components/records/tab-page";
import { Face } from "@/components/crm/records/feed-social";
import { dueText } from "@/components/crm/records/next-action-card";
import { fetchCrmTasks, type CrmTaskRecord, type CrmTaskRecordRef } from "@/lib/crm/crm-v2";
import { CRM_TASK_TYPE_LABELS } from "@/lib/crm/tasks";
import { Check, Checklist, Plus } from "@/lib/icons";
import { cn } from "@/lib/utils";

import { TaskDetail } from "./task-detail";
import { TaskFormSheet } from "./task-form-sheet";
import { useTaskCompletion } from "./use-task-completion";

/**
 * The Tasks section on a record page.
 *
 * Same tasks as the queue page, filtered to this record — but arranged as a
 * split rather than a flat register, because the two pages are used for
 * different things. The queue is a worklist you go down. A record's tasks are a
 * set you move *between*: you open one to see what the outcome was, decide it
 * needs a new due date, and then look at the next one. Every one of those used
 * to cost a form sheet over the top of the list.
 *
 * The selected task is held here rather than in the URL. A section of a record
 * is already a URL-addressable place; a *row inside* one is transient state,
 * and putting it in the query string would mean the browser's back button walks
 * back through every task somebody glanced at before it leaves the record.
 */
export function RecordTasksTab({
  record,
  currentUserId,
}: {
  record: CrmTaskRecordRef;
  currentUserId?: string;
}) {
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const key = ["crm-tasks", "record", record];

  const { data, isLoading } = useQuery({
    queryKey: key,
    // A record's tab shows everything filed against it, done or not — who it
    // is assigned to is the tab's content, not its filter.
    queryFn: () => fetchCrmTasks({ ...record, queue: "ALL", limit: 100 }),
  });

  const tasks = useMemo(() => data?.data ?? [], [data]);
  // Looked up by id every render rather than stored: the list is refetched
  // after every edit, and a held copy of the task would show the old due date
  // in the panel that just changed it.
  const selected = tasks.find((task) => task.id === selectedId) ?? null;

  // One instance, shared by the checkbox in the list and the checkbox in the
  // panel, so a typed task raises exactly one outcome dialog whichever one you
  // tick.
  const completion = useTaskCompletion({ currentUserId });

  const open = tasks.filter((task) => task.status === "OPEN");
  const done = tasks.filter((task) => task.status !== "OPEN");

  const newTask = (
    <Button size="sm" variant="primary" className="gap-1.5" onClick={() => setCreating(true)}>
      <Plus className="size-4" aria-hidden="true" />
      New task
    </Button>
  );

  const row = (task: CrmTaskRecord) => {
    const isDone = task.status === "COMPLETED";
    const due = dueText(task.dueAt);
    return (
      <tr key={task.id} className={cn("rec-row-in", isDone && "rec-task-done")}>
        <td style={{ width: 36 }}>
          <button
            type="button"
            role="checkbox"
            aria-checked={isDone}
            aria-label={isDone ? `Reopen ${task.title}` : `Mark ${task.title} done`}
            className={cn("rec-check rec-check-cell", isDone && "is-done")}
            onClick={() => completion.toggle(task)}
          >
            <span className="rec-check-bx" aria-hidden="true">
              <Check />
            </span>
          </button>
        </td>
        <td>
          <button type="button" className="rec-task-t" onClick={() => setSelectedId(task.id)}>
            {task.title}
          </button>
        </td>
        <td className="is-wide">{CRM_TASK_TYPE_LABELS[task.type] ?? task.type}</td>
        <td className={cn("is-mono", !isDone && due.late && "is-warn")}>
          <ClockDue task={task} />
        </td>
        <td className="is-wide">
          {task.assignedTo ? (
            <span className="inline-flex items-center gap-2">
              <Face name={task.assignedTo.name} size={20} />
              {task.assignedTo.name?.split(/\s+/)[0]}
            </span>
          ) : (
            <span className="is-muted">Nobody</span>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div>
      <TabHeading title="Tasks" count={open.length} actions={newTask} />

      {isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : tasks.length === 0 ? (
        <TabEmpty icon={<Checklist />} title="No tasks" action={newTask} />
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="rec-tt" aria-label="Tasks">
            <thead>
              <tr>
                <th aria-label="Done" />
                <th>Task</th>
                <th className="is-wide">Category</th>
                <th>Due</th>
                <th className="is-wide">Assignee</th>
              </tr>
            </thead>
            <tbody>
              <TabGroupRow label="To do" count={open.length} columns={5} />
              {open.map(row)}
              {done.length > 0 ? (
                <>
                  <TabGroupRow label="Done" count={done.length} columns={5} />
                  {done.map(row)}
                </>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      {/* A task opens beside the record rather than in a pane that sits
          empty until one is picked. */}
      <Sheet open={Boolean(selected)} onOpenChange={(next) => (!next ? setSelectedId(null) : undefined)}>
        <SheetContent side="right" className="w-full sm:max-w-md">
          <SheetTitle className="sr-only">{selected?.title ?? "Task"}</SheetTitle>
          {selected ? (
            <TaskDetail
              task={selected}
              currentUserId={currentUserId}
              onToggle={completion.toggle}
              onDeleted={() => setSelectedId(null)}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      {completion.dialogs}

      <TaskFormSheet
        open={creating}
        onOpenChange={setCreating}
        record={record}
        currentUserId={currentUserId}
      />
    </div>
  );
}

/** When a task is due, with its time when it has one. */
function ClockDue({ task }: { task: CrmTaskRecord }) {
  const date = new Date(task.dueAt);
  const day = date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const time = task.hasDueTime
    ? `, ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
    : "";
  return (
    <span suppressHydrationWarning>
      {day}
      {time}
    </span>
  );
}
