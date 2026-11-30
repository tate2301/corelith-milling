"use client";

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ChatCircle, ChevronDown, ChevronRight, FileText, Smiley } from "@/lib/icons";
import { QUIET_KINDS, type EventKind, eventKindStyle } from "@/components/crm/records/event-kind";
import { RichTextRenderer } from "@/components/crm/collaboration/rich-text-renderer";
import { SlidingSegments } from "@/components/records/sliding-segments";
import { feedItemKey, type FeedItemRef } from "@/lib/crm/feed";
import { cn } from "@/lib/utils";

import {
  Face,
  FeedFooter,
  InlineThread,
  ReactionPicker,
  threadCount,
  type FeedSocial,
  type ThreadSource,
} from "./feed-social";

const PAGE_SIZE = 25;

/**
 * The time of day, and nothing else.
 *
 * Same hydration contract as `ClientDate`: the first paint is a slice of the
 * raw ISO string, so the server bytes and the first client render are
 * identical, and only afterwards does the reader's locale come into it.
 */
const NO_RESUBSCRIBE = () => () => {};

function useHydrated() {
  // The server snapshot and the client's first snapshot are both `false`, so
  // hydration matches without a render-triggering setState.
  return useSyncExternalStore(
    NO_RESUBSCRIBE,
    () => true,
    () => false,
  );
}

export function ClientTime({ value }: { value: string }) {
  const hydrated = useHydrated();
  const date = new Date(value);
  if (!hydrated || Number.isNaN(date.getTime())) return <>{value.slice(11, 16)}</>;
  return <>{date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</>;
}

/**
 * One thing that happened, whatever kind of thing it was.
 *
 * The feed's whole job is to be the record's story, and a story told from one
 * table is not the story — it is whichever chapter that table happened to
 * keep. Site visits, tasks, comments and documents each live in their own
 * table for good reasons, and none of those reasons are the reader's problem.
 */
export type StoryEvent = {
  id: string;
  /** The row behind it, which reactions and threads are filed under. */
  item?: FeedItemRef;
  kind: EventKind;
  /** The sentence: "Nicolas Sharp created a task". */
  title: string;
  /** What was said, if anything was. */
  body?: string | null;
  occurredAt: string;
  actorName?: string | null;
  /** People on it, for an email or a meeting. */
  participants?: string[];
  /** Files, shown as chips. */
  attachments?: Array<{ name: string; href?: string }>;
  /** A quiet trailing note — "Created 8 days ago", a due date. */
  meta?: string | null;
  href?: string;
};

/**
 * Events that carry a body worth a card rather than one line.
 *
 * Every kind somebody *writes prose into*. The card says there are words in
 * here; the mark on the left says whose.
 */
const BOXED: ReadonlySet<EventKind> = new Set([
  "email",
  "note",
  "comment",
  "visit",
  "call",
  "whatsapp",
  "meeting",
]);

/**
 * The kinds that fold away: a stage move and a system line. A run of one is
 * left alone — a single grey control that reveals a single grey line saves
 * nothing.
 */
const FOLDABLE: ReadonlySet<EventKind> = new Set(["stage", "system"]);
const FOLD_FROM = 2;

function dayKey(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

/** "Today" and "Wed 25 Nov", the heading and the date it stands for. */
function dayLabel(iso: string, now: Date): { title: string; date: string } {
  const date = new Date(iso);
  const yesterday = new Date(now.getTime() - 86_400_000);
  const formatted = date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  if (dayKey(iso) === dayKey(now.toISOString())) return { title: "Today", date: formatted };
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return { title: "Yesterday", date: formatted };
  return { title: formatted, date: "" };
}

/** A day's heading in a feed: "Today Wed 25 Nov", stuck under the tabs. */
export function FeedDay({ iso }: { iso: string }) {
  const hydrated = useHydrated();
  const label = dayLabel(iso, new Date());
  return (
    <h3 className="rec-fsec">
      {hydrated ? label.title : dayKey(iso)}
      {hydrated && label.date ? <span>{label.date}</span> : null}
    </h3>
  );
}

/** What the author did, as the post's header says it: "Irving emailed". */
const POST_VERB: Partial<Record<EventKind, string>> = {
  email: "emailed",
  comment: "commented",
  call: "logged a call",
  note: "wrote a note",
  meeting: "met them",
  whatsapp: "messaged",
  visit: "wrote up the visit",
};

/** The verb, with how it went where the title records that: "logged a call · No answer". */
function postVerb(event: StoryEvent) {
  const verb = POST_VERB[event.kind] ?? eventKindStyle(event.kind).label.toLowerCase();
  const outcome = event.title.split(" · ")[1];
  return outcome ? `${verb} · ${outcome}` : verb;
}

/** What somebody wrote, as against what happened to the record. */
function isPost(event: StoryEvent) {
  return BOXED.has(event.kind) && Boolean(event.body);
}

type RowProps = {
  event: StoryEvent;
  social?: FeedSocial;
  /** The item whose thread is in the Details panel, drawn as the one in focus. */
  sideKey?: string | null;
  onOpenThread?: (source: ThreadSource) => void;
};

/** The mark an item wears on the rail: the author's face, or the kind's glyph. */
function badgeFor(event: StoryEvent) {
  if (isPost(event)) {
    return (
      <span className="rec-badge is-face">
        <Face name={event.actorName} size={22} />
      </span>
    );
  }
  const { icon: Icon, accent, label } = eventKindStyle(event.kind);
  return (
    <span className="rec-badge" data-accent={accent} title={label}>
      <Icon aria-hidden="true" />
    </span>
  );
}

/** The thread under an item: its state and its controls. */
function useThread(
  event: StoryEvent,
  social: FeedSocial | undefined,
  onOpenThread?: (source: ThreadSource) => void,
) {
  const [open, setOpen] = useState(false);
  const item = event.item;
  const has =
    Boolean(social && item) &&
    (social!.reactionsFor(item!).length > 0 || threadCount(social!.threadFor(item!)) > 0);

  const thread =
    social && item ? (
      <InlineThread
        item={item}
        social={social}
        open={open}
        onCollapse={() => setOpen(false)}
        onOpenInSidebar={
          onOpenThread
            ? () => {
                setOpen(false);
                onOpenThread({
                  item: item!,
                  title: event.title,
                  body: event.body,
                  actorName: event.actorName,
                  occurredAt: event.occurredAt,
                  badge: badgeFor(event),
                });
              }
            : undefined
        }
      />
    ) : null;

  const footer =
    social && item ? (
      <FeedFooter item={item} social={social} onToggleThread={() => setOpen((current) => !current)} />
    ) : null;

  return { open, setOpen, has, thread, footer, item };
}

function Attachments({ files }: { files: NonNullable<StoryEvent["attachments"]> }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {files.slice(0, 3).map((file, index) => (
        <li key={`${file.name}-${index}`}>
          <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border)] px-2 py-1 text-sm">
            <FileText className="size-3.5 text-[var(--text-subtle)]" />
            <span className="max-w-40 truncate">{file.name}</span>
          </span>
        </li>
      ))}
      {files.length > 3 ? (
        <li className="inline-flex items-center rounded-[var(--radius-md)] border border-[var(--border)] px-2 py-1 text-sm text-[var(--text-muted)]">
          +{files.length - 3}
        </li>
      ) : null}
    </ul>
  );
}

/**
 * Something somebody wrote — a note, an email, a call written up — as a card:
 * who, which kind, when, then the words, then what people made of it.
 */
function PostItem({ event, social, sideKey, onOpenThread }: RowProps) {
  const { thread, footer, item } = useThread(event, social, onOpenThread);
  const side = item && sideKey === feedItemKey(item);

  return (
    <article className={cn("rec-fi is-post", side && "is-side")}>
      {badgeFor(event)}
      <div className="rec-fcard">
        <div className="rec-fc-h">
          {event.actorName ? <b>{event.actorName}</b> : null}
          <span>{event.actorName ? postVerb(event) : event.title}</span>
          <time>
            <ClientTime value={event.occurredAt} />
          </time>
        </div>
        {event.participants && event.participants.length > 0 ? (
          <p className="rec-fc-sub">{event.participants.join(", ")}</p>
        ) : null}
        {event.body ? <RichTextRenderer body={event.body} className="rec-fc-b" /> : null}
        {event.attachments && event.attachments.length > 0 ? <Attachments files={event.attachments} /> : null}
        {event.meta ? <p className="rec-fc-sub">{event.meta}</p> : null}
        {footer}
      </div>
      {thread}
    </article>
  );
}

/**
 * Something that happened to the record — a quote raised, a visit booked, a
 * stage moved — as one line on the rail, with its mark in the kind's hue.
 */
function EventItem({ event, social, sideKey, onOpenThread }: RowProps) {
  const { thread, footer, has, item, setOpen } = useThread(event, social, onOpenThread);
  const quiet = QUIET_KINDS.has(event.kind);
  const side = item && sideKey === feedItemKey(item);

  return (
    <article className={cn("rec-fi is-event", has && "has-social", side && "is-side")}>
      {badgeFor(event)}
      <div className="rec-ev-row">
        <p className={cn("rec-ev-text", quiet && "is-quiet")}>
          {event.actorName ? <b>{event.actorName} </b> : null}
          <span className={event.actorName ? undefined : "rec-ev-title"}>{event.title}</span>
          {event.meta ? <span className="rec-ev-meta"> {event.meta}</span> : null}
        </p>
        <div className="rec-ev-side">
          {social && item ? (
            <span className="rec-ev-tools">
              <ReactionPicker
                onPick={(kind) => social.react(item, kind)}
                trigger={
                  <button type="button" className="rec-gh" aria-label="Add a reaction" title="Add a reaction">
                    <Smiley aria-hidden="true" />
                  </button>
                }
              />
              <button
                type="button"
                className="rec-gh"
                aria-label="Comment"
                title="Comment"
                onClick={() => setOpen(true)}
              >
                <ChatCircle aria-hidden="true" />
              </button>
            </span>
          ) : null}
          <time>
            <ClientTime value={event.occurredAt} />
          </time>
        </div>
      </div>
      {event.body ? <RichTextRenderer body={event.body} className="rec-ev-body" /> : null}
      {footer}
      {thread}
    </article>
  );
}

/**
 * A run of mechanical changes, folded into one line: closed it says how many,
 * open it is the same rows in the same order on the same rail.
 */
function FoldedRun({ events, ...rest }: Omit<RowProps, "event"> & { events: StoryEvent[] }) {
  const [open, setOpen] = useState(false);
  const newest = events[0];

  return (
    <article className="rec-fi is-event is-fold">
      <span className="rec-badge is-dash">
        <ChevronDown className={cn("rec-chev", open && "is-up")} aria-hidden="true" />
      </span>
      <div className="rec-ev-row">
        <p className="rec-ev-text">
          <button type="button" className="rec-fold-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide" : "View"} {events.length} changes
            <ChevronDown className={cn("rec-chev", open && "is-up")} aria-hidden="true" />
          </button>
        </p>
        <div className="rec-ev-side">
          <time>{newest ? <ClientTime value={newest.occurredAt} /> : null}</time>
        </div>
      </div>
      <div className={cn("rec-chg", open && "is-open")} inert={!open}>
        <div>
          <div className="rec-chg-in">
            {events.map((event) => (
              <EventItem key={`${event.kind}-${event.id}`} event={event} {...rest} />
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * A day's events, with runs of mechanical ones folded — within the day, since
 * the day heading is what gives every row its date.
 */
function foldRuns(events: StoryEvent[]): Array<StoryEvent | StoryEvent[]> {
  const out: Array<StoryEvent | StoryEvent[]> = [];
  let run: StoryEvent[] = [];

  const flush = () => {
    if (run.length >= FOLD_FROM) out.push(run);
    else out.push(...run);
    run = [];
  };

  for (const event of events) {
    if (FOLDABLE.has(event.kind)) {
      run.push(event);
      continue;
    }
    flush();
    out.push(event);
  }
  flush();

  return out;
}

type StoryFilter = "all" | "posts" | "activity";

/**
 * A record's whole story, day by day.
 *
 * Callers merge their own sources into `events` rather than this component
 * fetching them, because which sources exist depends on what the record is.
 * Given `social`, every item takes reactions and a thread of its own.
 */
export function RecordStory({
  events: allEvents,
  emptyMessage = "Nothing has happened here yet.",
  header,
  filterable,
  social,
  sideKey,
  onOpenThread,
}: {
  events: StoryEvent[];
  emptyMessage?: string;
  header?: ReactNode;
  /** All / Posts / Activity above the feed, with how many of each. */
  filterable?: boolean;
  social?: FeedSocial;
  sideKey?: string | null;
  /** "Open in sidebar" on a thread. */
  onOpenThread?: (source: ThreadSource) => void;
}) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [filter, setFilter] = useState<StoryFilter>("all");
  const postCount = allEvents.filter(isPost).length;
  const events = useMemo(
    () =>
      filter === "all"
        ? allEvents
        : allEvents.filter((event) => (filter === "posts") === isPost(event)),
    [allEvents, filter],
  );

  const groups = useMemo(() => {
    const sorted = [...events].sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
    );
    const shown = sorted.slice(0, visible);
    const map = new Map<string, StoryEvent[]>();
    for (const event of shown) {
      const key = dayKey(event.occurredAt);
      const bucket = map.get(key);
      if (bucket) bucket.push(event);
      else map.set(key, [event]);
    }
    return [...map.entries()].map(([key, entries]) => ({
      key,
      entries,
      items: foldRuns(entries),
    }));
  }, [events, visible]);

  const hydrated = useHydrated();

  const filters =
    filterable && allEvents.length > 0 ? (
      <SlidingSegments
        ariaLabel="Show"
        value={filter}
        onValueChange={(next) => {
          setFilter(next);
          setVisible(PAGE_SIZE);
        }}
        options={[
          { value: "all", label: "All", count: allEvents.length },
          { value: "posts", label: "Posts", count: postCount },
          { value: "activity", label: "Activity", count: allEvents.length - postCount },
        ]}
      />
    ) : null;

  if (events.length === 0) {
    return (
      <div className="space-y-5">
        {filters}
        <p className="py-6 text-center text-sm text-[var(--text-muted)]">
          {allEvents.length === 0
            ? emptyMessage
            : filter === "posts"
              ? "Nobody has written anything here yet."
              : "Nothing has happened to this record yet."}
        </p>
      </div>
    );
  }

  // One instant for every heading, so a feed rendered across midnight does not
  // label half its rows "Today" and half by date.
  const now = new Date();
  const rowProps = { social, sideKey, onOpenThread };

  return (
    <div className="space-y-4">
      {header}
      {filters}

      <div className="rec-feed">
        {groups.map((group) => {
          const label = dayLabel(group.entries[0].occurredAt, now);
          return (
            <section key={`${filter}-${group.key}`} className="rec-story-day">
              <h3 className="rec-fsec">
                {hydrated ? label.title : group.key}
                {hydrated && label.date ? <span>{label.date}</span> : null}
              </h3>
              <div className="rec-fitems">
                {group.items.map((item, index) =>
                  Array.isArray(item) ? (
                    <FoldedRun key={`fold-${group.key}-${index}`} events={item} {...rowProps} />
                  ) : isPost(item) ? (
                    <PostItem key={`${item.kind}-${item.id}`} event={item} {...rowProps} />
                  ) : (
                    <EventItem key={`${item.kind}-${item.id}`} event={item} {...rowProps} />
                  ),
                )}
              </div>
            </section>
          );
        })}
      </div>

      {visible < events.length ? (
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={() => setVisible((current) => current + PAGE_SIZE)}
        >
          Show older
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}
