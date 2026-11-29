"use client";

import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import { RecordTasksTab } from "@/components/crm/tasks/record-tasks-tab";
import {
  ConversationComposer,
  type ConversationTarget,
} from "@/components/crm/collaboration/conversation-composer";
import { SubSections } from "@/components/records/sub-sections";
import { RecordStory, type StoryEvent } from "./record-story";
import { AutomationTab } from "./automation-tab";
import { FilesTab } from "./files-tab";
import { RecordHistory } from "./record-history";
import type { FileOwnerKind } from "@/lib/crm/record-files";
import type { CollabEntity } from "@/lib/crm/collaboration";
import { fetchCrmComments, type CrmTaskRecordRef } from "@/lib/crm/crm-v2";

import { Checklist, Clock, FileText, FlowArrow, History, Payments } from "@/lib/icons";

import type { RecordTab } from "@/components/records/record-page-shell";

/**
 * The tabs every record has, written once.
 *
 * A record was implemented five times — lead, deal, company, person, site —
 * each composing its own timeline, its own comments, its own tasks. So a fix
 * to "the record page" landed on one of five and the report came back saying
 * it was not there, correctly. Three rounds went that way.
 *
 * These build the tab from a `RecordRef`, so a change to what a timeline
 * shows is a change to one function and appears on all five.
 */

export type RecordKind = "lead" | "deal" | "company" | "person" | "site";

export type RecordRef = { kind: RecordKind; id: string };

/** The collaboration layer's name for the same record. */
export const COLLAB: Record<RecordKind, CollabEntity> = {
  lead: "LEAD",
  deal: "DEAL",
  company: "COMPANY",
  person: "PERSON",
  site: "SITE",
};

/** The task layer's name for the same record. */
export function taskRef(ref: RecordRef): CrmTaskRecordRef {
  switch (ref.kind) {
    case "lead":
      return { leadId: ref.id };
    case "deal":
      return { dealId: ref.id };
    case "company":
      return { clientId: ref.id };
    case "person":
      return { personId: ref.id };
    case "site":
      return { siteId: ref.id };
  }
}

/**
 * Every record can be talked about, including a site — the composer decides
 * for itself which kinds it can offer. A site is a place rather than a
 * correspondent, so it takes comments and not logged calls.
 */
function conversationTarget(ref: RecordRef): ConversationTarget {
  return { kind: ref.kind, id: ref.id };
}

/**
 * The record's one feed: what was said and what happened, in one order.
 *
 * Comments used to be a section of their own, seven rows along the rail, while
 * notes and calls were at the top of the timeline — so a record's conversation
 * was split across two screens by a distinction (internal or not) that the
 * reader does not have in their head when they are looking for what somebody
 * said. `buildStory` has always taken comments; nothing ever passed them.
 */
/**
 * This record's comments, shaped for `buildStory`.
 *
 * A hook rather than something `conversationTab` does for itself, because the
 * tab builders are plain functions called during a page's render and a hook
 * hidden inside one is a rules-of-hooks bug waiting for the first conditional
 * tab. The page calls this, then hands the result to `buildStory` alongside
 * the activities.
 */
export function useRecordComments(ref: RecordRef) {
  const entity = COLLAB[ref.kind];
  const { data } = useQuery({
    queryKey: ["crm-comments", entity, ref.id],
    queryFn: () => fetchCrmComments(entity, ref.id),
  });

  return useMemo(
    () =>
      (data ?? [])
        // A comment about one item in the feed belongs to that item's thread,
        // not to the feed as a post of its own.
        .filter((comment) => !comment.anchorType)
        .map((comment) => ({
          id: comment.id,
          body: comment.body,
          createdAt: comment.createdAt,
          author: { id: comment.createdBy.id, name: comment.createdBy.name },
        })),
    [data],
  );
}

export function conversationTab({
  ref,
  events,
  emptyMessage,
}: {
  ref: RecordRef;
  events: StoryEvent[];
  emptyMessage?: string;
}): RecordTab {
  return {
    value: "timeline",
    label: "Conversation",
    icon: Clock,
    content: (
      <div className="space-y-4 md:space-y-0">
        {/* The composer pins to the top of the conversation pane.

            A record's conversation is the one section people arrive at with
            something to say, and on a lead with forty messages the reply box
            was forty messages up. Pinned, "add a note" is always one click
            away and the timeline runs underneath it.

            It bleeds out of the pane's padding and puts it back as its own, so
            the hairline reaches both edges and no row shows through the strip
            above the box on the way past. The pane's background rather than
            white: the composer card is what should read as raised, not the
            band holding it. */}
        <div className="md:sticky md:top-0 md:z-20 md:-mx-4 md:-mt-3 md:border-b md:border-[var(--border)] md:bg-[var(--canvas)] md:px-4 md:pb-2.5 md:pt-3">
          <ConversationComposer target={conversationTarget(ref)} />
        </div>
        <div className="md:pb-6 md:pt-1">
          <RecordStory events={events} emptyMessage={emptyMessage} />
        </div>
      </div>
    ),
  };
}

export function tasksTab({
  ref,
  currentUserId,
}: {
  ref: RecordRef;
  currentUserId?: string;
}): RecordTab {
  return {
    value: "tasks",
    label: "Tasks",
    icon: Checklist,
    content: <RecordTasksTab record={taskRef(ref)} currentUserId={currentUserId} />,
  };
}

/**
 * The audit trail, in one section.
 *
 * Three rows in the rail — History, Field history, Mentions — for one
 * question: what has this record been through, and where else does it come up.
 * They are genuinely different lists, which is why they were separate; they
 * are not different *destinations*, which is why they no longer are.
 */
export function historyTab({
  ref,
  activities,
  fieldHistoryEntity,
}: {
  ref: RecordRef;
  /** The record's activity log, where its stage moves and field changes are kept. */
  activities?: Parameters<typeof RecordHistory>[0]["activities"];
  /** For a record with no activity log: the field-history layer's name for it. */
  fieldHistoryEntity?: string;
}): RecordTab {
  return {
    value: "history",
    label: "History",
    icon: History,
    titled: true,
    content: (
      <RecordHistory
        recordId={ref.id}
        activities={activities}
        fieldHistoryEntity={fieldHistoryEntity}
        exportName={`${ref.kind}-history`}
      />
    ),
  };
}

/** The automation layer's name for the same record. */
const AUTOMATION_ENTITY: Record<RecordKind, "LEAD" | "DEAL" | "PERSON" | "COMPANY" | "SITE"> = {
  lead: "LEAD",
  deal: "DEAL",
  company: "COMPANY",
  person: "PERSON",
  site: "SITE",
};

/**
 * What the workflows have done here, and what could still fire.
 *
 * On every kind rather than only the two that triggers currently reach: a
 * company page saying "nothing is watching this record" is a useful answer,
 * and a tab that appears and disappears depending on the record type is a tab
 * people stop looking for.
 */
export function automationTab({ ref }: { ref: RecordRef }): RecordTab {
  return {
    value: "automation",
    label: "Workflows",
    icon: FlowArrow,
    content: <AutomationTab entity={AUTOMATION_ENTITY[ref.kind]} recordId={ref.id} />,
  };
}

/**
 * Money documents on a record — quotes, invoices, receipts, and supplier
 * purchasing items — rendered with the Books UI and financial summary.
 */
export function moneyTab({
  documents,
  documentCount,
}: {
  documents: ReactNode;
  documentCount?: number;
}): RecordTab {
  return {
    value: "documents",
    label: "Money",
    icon: Payments,
    count: documentCount,
    content: documents,
  };
}

/**
 * Uploaded files and attachments on a record.
 *
 * Money documents (quotes, invoices, receipts) live in their own `moneyTab`
 * ("Money"), while generic uploaded files live here ("Files").
 */
export function paperworkTab({
  ref,
  documents,
  documentCount,
}: {
  ref: RecordRef;
  documents?: ReactNode;
  documentCount?: number;
}): RecordTab {
  if (!documents) {
    return {
      value: "files",
      label: "Files",
      icon: FileText,
      content: <FilesTab owner={FILE_OWNER[ref.kind]} ownerId={ref.id} />,
    };
  }
  return {
    value: "documents",
    label: "Documents",
    icon: FileText,
    count: documentCount,
    content: (
      <SubSections
        label="Paperwork"
        sections={[
          {
            value: "documents",
            label: "Issued",
            count: documentCount,
            content: documents,
          },
          {
            value: "files",
            label: "Uploads",
            content: <FilesTab owner={FILE_OWNER[ref.kind]} ownerId={ref.id} />,
          },
        ]}
      />
    ),
  };
}

/** The file layer's name for the same record. */
const FILE_OWNER: Record<RecordKind, FileOwnerKind> = {
  lead: "lead",
  deal: "deal",
  company: "company",
  person: "person",
  site: "site",
};

/** A tab a single record type adds to the shared set. */
export function extraTab(tab: RecordTab): RecordTab {
  return tab;
}
