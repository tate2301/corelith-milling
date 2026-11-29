"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/components/books/bk-list";
import { EntityLink } from "@/components/records/entity-link";
import { SlidingSegments } from "@/components/records/sliding-segments";
import { TabEmpty, TabHeading } from "@/components/records/tab-page";
import { fetchJson } from "@/lib/api-client";
import { fieldLabel } from "@/lib/crm/field-history";
import type { FieldChange } from "@/lib/crm/history";
import { ChevronDown, ChevronRight, Download, History } from "@/lib/icons";
import { cn } from "@/lib/utils";

import { Face } from "./feed-social";
import { ClientTime, FeedDay } from "./record-story";

type Activity = {
  id: string;
  type: string;
  subject: string;
  body: string | null;
  metadata: unknown;
  occurredAt: string;
  createdBy?: { id: string; name: string | null } | null;
};

type Mention = {
  id: string;
  kind: "comment" | "activity";
  body: string;
  occurredAt: string;
  authorName: string | null;
  source: { kind: string; id: string; label: string; href: string } | null;
};

type HistoryKind = "stage" | "field" | "document" | "mention";

type Change = { field: string; from: string | null; to: string | null };

type HistoryRow = {
  id: string;
  kind: HistoryKind;
  actorName: string;
  /** What they did, after their name: "moved the deal to Quoted". */
  verb: string;
  occurredAt: string;
  changes: Change[];
  /** Where a mention was made. */
  link?: { href: string; label: string } | null;
};

const DOCUMENT_TYPES = new Set([
  "DOCUMENT_CREATED",
  "DOCUMENT_SENT",
  "DOCUMENT_APPROVED",
  "DOCUMENT_DECLINED",
  "PAYMENT_RECORDED",
]);

function valueOf(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
}

function lowerFirst(text: string) {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** The record's own changes, from its activity log. */
export function historyRows(activities: Activity[]): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (const activity of activities) {
    const actorName = activity.createdBy?.name ?? "The system";
    const metadata = activity.metadata as { kind?: string; changes?: FieldChange[] } | null;
    if (activity.type === "STAGE_CHANGE") {
      rows.push({
        id: activity.id,
        kind: "stage",
        actorName,
        verb: lowerFirst(activity.subject),
        occurredAt: activity.occurredAt,
        changes: [],
      });
    } else if (activity.type === "SYSTEM" && metadata?.kind === "FIELD_CHANGE") {
      const changes = (metadata.changes ?? []).map((change) => ({
        field: change.label ?? change.field,
        from: valueOf(change.from),
        to: valueOf(change.to),
      }));
      rows.push({
        id: activity.id,
        kind: "field",
        actorName,
        verb:
          changes.length === 1
            ? `changed ${changes[0].field}`
            : `changed ${changes.length} fields`,
        occurredAt: activity.occurredAt,
        changes,
      });
    } else if (DOCUMENT_TYPES.has(activity.type)) {
      rows.push({
        id: activity.id,
        kind: "document",
        actorName,
        verb: lowerFirst(activity.subject),
        occurredAt: activity.occurredAt,
        changes: [],
      });
    }
  }
  return rows;
}

type StoredFieldChange = {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
  changedBy: { id: string; name: string | null } | null;
};

/**
 * A record with no activity log of its own (a site) keeps its field changes
 * one row per field; one edit that changed three fields reads as one row.
 */
export function fieldHistoryRows(changes: StoredFieldChange[]): HistoryRow[] {
  const edits = new Map<string, HistoryRow>();
  for (const change of changes) {
    const key = `${change.changedBy?.id ?? "system"}-${change.createdAt.slice(0, 19)}`;
    const row = edits.get(key) ?? {
      id: `field-${change.id}`,
      kind: "field" as const,
      actorName: change.changedBy?.name ?? "The system",
      verb: "",
      occurredAt: change.createdAt,
      changes: [],
    };
    row.changes.push({ field: fieldLabel(change.field), from: change.oldValue, to: change.newValue });
    row.verb = row.changes.length === 1 ? `changed ${row.changes[0].field}` : `changed ${row.changes.length} fields`;
    edits.set(key, row);
  }
  return [...edits.values()];
}

function dayKey(iso: string) {
  return new Date(iso).toISOString().slice(0, 10);
}

/** One change to the record, opening to what it changed from and to. */
function Row({ row }: { row: HistoryRow }) {
  const [open, setOpen] = useState(false);
  const count = row.changes.length;

  return (
    <>
      <tr className="rec-row-in">
        <td style={{ width: 40 }}>
          <Face name={row.actorName} size={24} />
        </td>
        <td>
          <b className="font-semibold">{row.actorName}</b> {row.verb}
          {row.link ? (
            <>
              {" in "}
              <EntityLink href={row.link.href}>{row.link.label}</EntityLink>
            </>
          ) : null}
        </td>
        <td className="is-mono" style={{ width: 96 }}>
          <ClientTime value={row.occurredAt} />
        </td>
        <td className="rec-tt-acts" style={{ width: 120 }}>
          {count > 0 ? (
            <button
              type="button"
              className="rec-gh"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {count} {count === 1 ? "change" : "changes"}
              <ChevronDown className={cn("rec-chev", open && "is-up")} aria-hidden="true" />
            </button>
          ) : null}
        </td>
      </tr>
      {count > 0 ? (
        <tr className={cn("rec-tt-x", open && "is-open")}>
          <td colSpan={4}>
            <div className={cn("rec-chg", open && "is-open")} inert={!open}>
              <div>
                <ul className="rec-chl">
                  {row.changes.map((change, index) => (
                    <li key={index}>
                      <b>{change.field}</b>
                      <span className="from">{change.from ?? "Empty"}</span>
                      <ChevronRight aria-hidden="true" />
                      <b>{change.to ?? "Empty"}</b>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

type Filter = "all" | HistoryKind;

/**
 * What this record has been through, in one list: its stage moves, the
 * fields people changed, its paperwork, and where else it is mentioned.
 *
 * One list with a filter rather than three tabs, because the question is one
 * question — what happened to this record — and the answer reads in order.
 */
export function RecordHistory({
  recordId,
  activities,
  fieldHistoryEntity,
  exportName = "record-history",
}: {
  recordId: string;
  /** The record's activity log, where its stage moves and field changes are kept. */
  activities?: Activity[];
  /** For a record with no activity log: the field-history layer's name for it. */
  fieldHistoryEntity?: string;
  exportName?: string;
}) {
  const [filter, setFilter] = useState<Filter>("all");

  const mentionsQuery = useQuery({
    queryKey: ["crm", "mentions", recordId],
    queryFn: () => fetchJson<{ data: Mention[] }>(`/api/v2/crm/mentions?recordId=${recordId}`),
  });

  const fieldsQuery = useQuery({
    queryKey: ["crm-field-history", fieldHistoryEntity, recordId],
    queryFn: () =>
      fetchJson<{ data: StoredFieldChange[] }>(
        `/api/v2/crm/field-history?entity=${fieldHistoryEntity}&recordId=${recordId}`,
      ),
    enabled: Boolean(fieldHistoryEntity),
  });

  const rows = useMemo(() => {
    const mentions: HistoryRow[] = (mentionsQuery.data?.data ?? []).map((mention) => ({
      id: `mention-${mention.id}`,
      kind: "mention",
      actorName: mention.authorName ?? "Someone",
      verb: "mentioned this record",
      occurredAt: mention.occurredAt,
      changes: [],
      link: mention.source ? { href: mention.source.href, label: mention.source.label } : null,
    }));
    const own = activities
      ? historyRows(activities)
      : fieldHistoryRows(fieldsQuery.data?.data ?? []);
    return [...own, ...mentions].sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
    );
  }, [activities, fieldsQuery.data, mentionsQuery.data]);

  const count = (kind: Filter) => (kind === "all" ? rows.length : rows.filter((row) => row.kind === kind).length);
  const shown = filter === "all" ? rows : rows.filter((row) => row.kind === filter);

  const days = useMemo(() => {
    const map = new Map<string, HistoryRow[]>();
    for (const row of shown) {
      const key = dayKey(row.occurredAt);
      map.set(key, [...(map.get(key) ?? []), row]);
    }
    return [...map.entries()];
  }, [shown]);

  const download = () => {
    const head = ["When", "Who", "What", "Field", "From", "To"];
    const data: Array<Array<string | number>> = shown.flatMap((row) =>
      row.changes.length > 0
        ? row.changes.map((change) => [
            row.occurredAt,
            row.actorName,
            row.verb,
            change.field,
            change.from ?? "",
            change.to ?? "",
          ])
        : [[row.occurredAt, row.actorName, row.verb, "", "", ""]],
    );
    downloadCsv(`${exportName}.csv`, head, data);
  };

  return (
    <div>
      <TabHeading
        title="History"
        actions={
          <Button size="sm" variant="secondary" onClick={download} disabled={shown.length === 0}>
            <Download className="size-4" aria-hidden="true" />
            Export CSV
          </Button>
        }
      />
      <SlidingSegments
        className="mb-4"
        ariaLabel="Show"
        value={filter}
        onValueChange={setFilter}
        options={[
          { value: "all", label: "All", count: count("all") },
          { value: "stage", label: "Stage", count: count("stage") },
          { value: "field", label: "Fields", count: count("field") },
          { value: "document", label: "Documents", count: count("document") },
          { value: "mention", label: "Mentions", count: count("mention") },
        ]}
      />

      {shown.length === 0 ? (
        <TabEmpty icon={<History />} title={filter === "mention" ? "No mentions" : "No history"} />
      ) : (
        <div className="rec-hist">
          {days.map(([key, list]) => (
            <section key={`${filter}-${key}`} className="rec-hist-day rec-story-day">
              <FeedDay iso={list[0].occurredAt} />
              <table className="rec-tt">
                <tbody>
                  {list.map((row) => (
                    <Row key={row.id} row={row} />
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
