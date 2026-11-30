"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

import { useToast } from "@/components/ui/use-toast";
import { getApiErrorMessage } from "@/lib/api-client";
import {
  createCrmComment,
  fetchCrmComments,
  fetchCrmReactions,
  toggleCrmReaction,
  type CrmCommentRecord,
} from "@/lib/crm/crm-v2";
import {
  REACTION_KINDS,
  REACTION_LABELS,
  feedItemKey,
  groupReactions,
  type FeedItemRef,
  type ReactionKind,
  type ReactionRecord,
} from "@/lib/crm/feed";
import { RichTextRenderer } from "@/components/crm/collaboration/rich-text-renderer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Lightbulb as Bulb,
  ChatCircle,
  CheckCircle,
  ChevronUpIcon,
  Eye,
  Heart,
  ArrowBendUpLeft as Return,
  Send,
  SidebarRight,
  Smiley,
  ThumbsUp,
  type LucideIcon,
} from "@/lib/icons";
import { cn } from "@/lib/utils";

import { COLLAB, type RecordRef } from "./record-tabs";

/** The glyph and hue each reaction wears — the same five everywhere. */
export const REACTION_STYLE: Record<ReactionKind, { icon: LucideIcon; accent: string }> = {
  LIKE: { icon: ThumbsUp, accent: "blue" },
  LOVE: { icon: Heart, accent: "red" },
  DONE: { icon: CheckCircle, accent: "green" },
  SEEN: { icon: Eye, accent: "teal" },
  IDEA: { icon: Bulb, accent: "amber" },
};

export type ThreadComment = {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string | null };
  replies: ThreadComment[];
  /** One level of replies: a reply is never replied to. */
  canReply: boolean;
};

function toThreadComment(comment: CrmCommentRecord, canReply: boolean): ThreadComment {
  return {
    id: comment.id,
    body: comment.body,
    createdAt: comment.createdAt,
    author: { id: comment.createdBy.id, name: comment.createdBy.name },
    replies: (comment.replies ?? []).map((reply) => toThreadComment(reply, false)),
    canReply,
  };
}

/**
 * Every item's thread, keyed by the item.
 *
 * A comment that names a feed item is that item's thread. A post's existing
 * replies are part of its thread too, so nothing said under a comment before
 * threads existed goes missing from it.
 */
export function buildThreads(comments: CrmCommentRecord[]): Map<string, ThreadComment[]> {
  const threads = new Map<string, ThreadComment[]>();
  const push = (key: string, comment: ThreadComment) => threads.set(key, [...(threads.get(key) ?? []), comment]);
  for (const comment of comments) {
    if (comment.anchorType && comment.anchorId) {
      push(feedItemKey({ type: comment.anchorType, id: comment.anchorId }), toThreadComment(comment, true));
    } else {
      for (const reply of comment.replies ?? []) {
        push(feedItemKey({ type: "COMMENT", id: comment.id }), toThreadComment(reply, false));
      }
    }
  }
  for (const [key, list] of threads) {
    threads.set(
      key,
      [...list].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    );
  }
  return threads;
}

export function threadCount(thread: ThreadComment[]) {
  return thread.reduce((sum, comment) => sum + 1 + comment.replies.length, 0);
}

/**
 * What people have said and felt about each item in a record's feed:
 * reactions, threads, and the writes that add to both.
 *
 * Reads the record's comments under the same key as the feed's posts, so a
 * comment posted here and a post written in the composer arrive in one fetch.
 */
export function useFeedSocial(record: RecordRef) {
  const entity = COLLAB[record.kind];
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: session } = useSession();
  const me = session?.user ? { id: session.user.id, name: session.user.name ?? null } : null;

  const commentsKey = ["crm-comments", entity, record.id];
  const reactionsKey = ["crm-reactions", entity, record.id];

  const commentsQuery = useQuery({
    queryKey: commentsKey,
    queryFn: () => fetchCrmComments(entity, record.id),
  });
  const reactionsQuery = useQuery({
    queryKey: reactionsKey,
    queryFn: () => fetchCrmReactions(entity, record.id),
  });

  const threads = useMemo(() => buildThreads(commentsQuery.data ?? []), [commentsQuery.data]);
  const reactions = useMemo(() => groupReactions(reactionsQuery.data ?? []), [reactionsQuery.data]);

  const react = useMutation({
    mutationFn: (input: { item: FeedItemRef; kind: ReactionKind }) =>
      toggleCrmReaction({ entity, recordId: record.id, ...input }),
    // The chip answers the press at once; the server agrees a moment later.
    onMutate: async ({ item, kind }) => {
      if (!me) return;
      await queryClient.cancelQueries({ queryKey: reactionsKey });
      const before = queryClient.getQueryData<ReactionRecord[]>(reactionsKey);
      const list = before ?? [];
      const mine = (row: ReactionRecord) =>
        row.itemType === item.type && row.itemId === item.id && row.kind === kind && row.user.id === me.id;
      queryClient.setQueryData<ReactionRecord[]>(
        reactionsKey,
        list.some(mine)
          ? list.filter((row) => !mine(row))
          : [...list, { itemType: item.type, itemId: item.id, kind, user: me }],
      );
      return { before };
    },
    onError: (error, _input, context) => {
      if (context?.before) queryClient.setQueryData(reactionsKey, context.before);
      toast({ title: "Could not save that", description: getApiErrorMessage(error), variant: "destructive" });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: reactionsKey }),
  });

  const comment = useMutation({
    mutationFn: (input: { item: FeedItemRef; body: string; parentId?: string }) =>
      createCrmComment({
        entity,
        recordId: record.id,
        body: input.body,
        ...(input.parentId ? { parentId: input.parentId } : { anchor: input.item }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: commentsKey }),
    onError: (error) =>
      toast({ title: "Could not post that", description: getApiErrorMessage(error), variant: "destructive" }),
  });

  return {
    me,
    reactionsFor: (item: FeedItemRef) => reactions.get(feedItemKey(item)) ?? [],
    threadFor: (item: FeedItemRef) => threads.get(feedItemKey(item)) ?? [],
    react: (item: FeedItemRef, kind: ReactionKind) => react.mutate({ item, kind }),
    comment: (item: FeedItemRef, body: string, parentId?: string) =>
      comment.mutateAsync({ item, body, parentId }),
    posting: comment.isPending,
  };
}

export type FeedSocial = ReturnType<typeof useFeedSocial>;

export function initials(name: string | null | undefined) {
  return (name ?? "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

/** A person, as the small round mark the feed uses. */
export function Face({ name, size = 22 }: { name: string | null | undefined; size?: number }) {
  return (
    <span
      className="rec-fface"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      title={name ?? undefined}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

function shortName(name: string | null | undefined) {
  return (name ?? "Someone").split(/\s+/)[0];
}

/** The five reactions, as the row that opens over the smile. */
export function ReactionPicker({
  onPick,
  trigger,
}: {
  onPick: (kind: ReactionKind) => void;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-auto p-1">
        <div className="rec-rxp" role="group" aria-label="React">
          {REACTION_KINDS.map((kind) => {
            const { icon: Icon, accent } = REACTION_STYLE[kind];
            return (
              <button
                key={kind}
                type="button"
                data-accent={accent}
                title={REACTION_LABELS[kind]}
                aria-label={REACTION_LABELS[kind]}
                onClick={() => {
                  setOpen(false);
                  onPick(kind);
                }}
              >
                <Icon weight="fill" />
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Under an item: its reactions as chips, the smile that adds one, and the
 * thread's count with the faces in it — or "Comment" when there is none yet.
 */
export function FeedFooter({
  item,
  social,
  onToggleThread,
}: {
  item: FeedItemRef;
  social: FeedSocial;
  onToggleThread: () => void;
}) {
  const groups = social.reactionsFor(item);
  const thread = social.threadFor(item);
  const count = threadCount(thread);
  const faces = [
    ...new Map(
      thread.flatMap((comment) => [comment.author, ...comment.replies.map((reply) => reply.author)]).map(
        (author) => [author.id, author],
      ),
    ).values(),
  ].slice(0, 3);

  return (
    <div className="rec-ffoot">
      {groups.map(({ kind, people }) => {
        const { icon: Icon, accent } = REACTION_STYLE[kind];
        const mine = people.some((person) => person.id === social.me?.id);
        return (
          <button
            key={kind}
            type="button"
            data-accent={accent}
            className={cn("rec-rxc", mine && "is-mine")}
            aria-pressed={mine}
            title={`${REACTION_LABELS[kind]}: ${people.map((person) => shortName(person.name)).join(", ")}`}
            onClick={() => social.react(item, kind)}
          >
            <Icon weight="fill" aria-hidden="true" />
            <span>{people.length}</span>
          </button>
        );
      })}
      <ReactionPicker
        onPick={(kind) => social.react(item, kind)}
        trigger={
          <button type="button" className="rec-gh" title="Add a reaction" aria-label="Add a reaction">
            <Smiley aria-hidden="true" />
          </button>
        }
      />
      <button
        type="button"
        className={cn("rec-gh rec-cb", count > 0 && "has-count")}
        onClick={onToggleThread}
        title="Comments"
      >
        {count > 0 ? (
          <>
            <span className="rec-fstack">
              {faces.map((face) => (
                <Face key={face.id} name={face.name} size={18} />
              ))}
            </span>
            <span>{count}</span>
          </>
        ) : (
          <>
            <ChatCircle aria-hidden="true" />
            <span>Comment</span>
          </>
        )}
      </button>
    </div>
  );
}

function ClockTime({ value }: { value: string }) {
  const date = new Date(value);
  return (
    <time dateTime={value} suppressHydrationWarning>
      {Number.isNaN(date.getTime())
        ? ""
        : date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
    </time>
  );
}

/** One person's comment in a thread, with its heart, its replies and Reply. */
function ThreadRow({
  comment,
  item,
  social,
}: {
  comment: ThreadComment;
  item: FeedItemRef;
  social: FeedSocial;
}) {
  const [replying, setReplying] = useState(false);
  const [draft, setDraft] = useState("");
  const heartRef: FeedItemRef = { type: "COMMENT", id: comment.id };
  const hearts = social.reactionsFor(heartRef).find((group) => group.kind === "LOVE")?.people ?? [];
  const hearted = hearts.some((person) => person.id === social.me?.id);

  const send = async () => {
    const body = draft.trim();
    if (!body) return setReplying(false);
    await social.comment(item, body, comment.id);
    setDraft("");
    setReplying(false);
  };

  return (
    <div className="rec-cm">
      <Face name={comment.author.name} size={24} />
      <div className="rec-cm-main">
        <div className="rec-cm-h">
          <b>{shortName(comment.author.name)}</b>
          <ClockTime value={comment.createdAt} />
        </div>
        <RichTextRenderer body={comment.body} className="rec-cm-b" />
        <div className="rec-cm-a">
          <button
            type="button"
            className={cn("rec-gh", hearted && "is-on")}
            data-accent="red"
            aria-pressed={hearted}
            aria-label="Love this comment"
            onClick={() => social.react(heartRef, "LOVE")}
          >
            <Heart weight={hearted ? "fill" : "regular"} aria-hidden="true" />
            {hearts.length || ""}
          </button>
          {comment.canReply ? (
            <button type="button" className="rec-gh" onClick={() => setReplying(true)}>
              <Return aria-hidden="true" />
              Reply
            </button>
          ) : null}
        </div>
        {comment.replies.length > 0 || replying ? (
          <div className="rec-cm-rep">
            {comment.replies.map((reply) => (
              <div key={reply.id} className="rec-cm rec-cm-enter">
                <Face name={reply.author.name} size={20} />
                <div className="rec-cm-main">
                  <div className="rec-cm-h">
                    <b>{shortName(reply.author.name)}</b>
                    <ClockTime value={reply.createdAt} />
                  </div>
                  <RichTextRenderer body={reply.body} className="rec-cm-b" />
                </div>
              </div>
            ))}
            {replying ? (
              <div className="rec-cm-new">
                <Face name={social.me?.name} size={20} />
                <input
                  autoFocus
                  className="rec-inp"
                  placeholder="Reply"
                  aria-label="Reply"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void send();
                    if (event.key === "Escape") setReplying(false);
                  }}
                />
                <button type="button" className="rec-send" aria-label="Send reply" onClick={() => void send()}>
                  <Send aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The thread's comments and the box that adds one. */
export function ThreadBody({
  item,
  social,
  autoFocus,
}: {
  item: FeedItemRef;
  social: FeedSocial;
  autoFocus?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const thread = social.threadFor(item);

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    await social.comment(item, body);
    setDraft("");
  };

  return (
    <>
      {thread.length > 0 ? (
        <div className="rec-cm-list">
          {thread.map((comment) => (
            <ThreadRow key={comment.id} comment={comment} item={item} social={social} />
          ))}
        </div>
      ) : null}
      <div className="rec-cm-new rec-cm-box">
        <Face name={social.me?.name} size={24} />
        <input
          autoFocus={autoFocus}
          className="rec-inp"
          placeholder="Write a comment"
          aria-label="Write a comment"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void send();
          }}
        />
        <button
          type="button"
          className="rec-send"
          aria-label="Send comment"
          title="Send (Enter)"
          disabled={!draft.trim() || social.posting}
          onClick={() => void send()}
        >
          <Send aria-hidden="true" />
        </button>
      </div>
    </>
  );
}

/**
 * An item's thread, open under it in the feed. "Open in sidebar" moves it to
 * the Details panel, where it stays while the feed scrolls.
 */
export function InlineThread({
  item,
  social,
  open,
  onCollapse,
  onOpenInSidebar,
}: {
  item: FeedItemRef;
  social: FeedSocial;
  open: boolean;
  onCollapse: () => void;
  onOpenInSidebar?: () => void;
}) {
  return (
    <div className={cn("rec-thr", open && "is-open")} inert={!open}>
      <div>
        <div className="rec-thr-box">
          <div className="rec-thr-h">
            <b>Thread</b>
            <span className="ml-auto flex items-center gap-1">
              {onOpenInSidebar ? (
                <button type="button" className="rec-gh" onClick={onOpenInSidebar}>
                  <SidebarRight aria-hidden="true" />
                  Open in sidebar
                </button>
              ) : null}
              <button type="button" className="rec-gh" aria-label="Collapse thread" onClick={onCollapse}>
                <ChevronUpIcon aria-hidden="true" />
              </button>
            </span>
          </div>
          {open ? <ThreadBody item={item} social={social} autoFocus /> : null}
        </div>
      </div>
    </div>
  );
}

/** What a thread in the Details panel is about, drawn above it. */
export type ThreadSource = {
  item: FeedItemRef;
  title: string;
  body?: string | null;
  actorName?: string | null;
  occurredAt: string;
  badge: ReactNode;
};

/**
 * A feed item's thread in the Details panel: the item it is about, then the
 * thread. It stays put while the feed scrolls, which is the point of moving it.
 */
export function useSideThread(social: FeedSocial) {
  const [source, setSource] = useState<ThreadSource | null>(null);
  const count = source ? threadCount(social.threadFor(source.item)) : 0;

  const panelView = source
    ? {
        title: "Thread",
        sub: `${count} ${count === 1 ? "comment" : "comments"}`,
        onBack: () => setSource(null),
        content: (
          <>
            <div className="rec-tp-src">
              {source.badge}
              <div className="min-w-0 flex-1">
                <div className="rec-fc-h">
                  {source.actorName ? <b>{source.actorName}</b> : null}
                  <ClockTime value={source.occurredAt} />
                </div>
                <p className="m-0 font-medium">{source.title}</p>
                {source.body ? <RichTextRenderer body={source.body} className="rec-fc-b mt-1" /> : null}
              </div>
            </div>
            <div className="rec-tp-box">
              <ThreadBody key={feedItemKey(source.item)} item={source.item} social={social} autoFocus />
            </div>
          </>
        ),
      }
    : null;

  return {
    open: setSource,
    panelView,
    sideKey: source ? feedItemKey(source.item) : null,
  };
}
