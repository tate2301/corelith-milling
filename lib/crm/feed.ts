/**
 * The pieces of a record's feed that people respond to: what produced an
 * item, and the five reactions it takes. Pure, so the page and the API share
 * one list.
 */
export const FEED_ITEM_TYPES = ["ACTIVITY", "COMMENT", "DOCUMENT", "VISIT", "TASK", "RECORD"] as const;
export type FeedItemType = (typeof FEED_ITEM_TYPES)[number];

export const REACTION_KINDS = ["LIKE", "LOVE", "DONE", "SEEN", "IDEA"] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

export const REACTION_LABELS: Record<ReactionKind, string> = {
  LIKE: "Like",
  LOVE: "Love",
  DONE: "Done",
  SEEN: "Seen",
  IDEA: "Idea",
};

/** One feed item, as a key that reactions and threads are filed under. */
export type FeedItemRef = { type: FeedItemType; id: string };

export function feedItemKey(ref: FeedItemRef): string {
  return `${ref.type}:${ref.id}`;
}

export type ReactionRecord = {
  itemType: FeedItemType;
  itemId: string;
  kind: ReactionKind;
  user: { id: string; name: string | null };
};

/** Each item's reactions, by kind, in the order the picker lists them. */
export function groupReactions(
  reactions: ReactionRecord[],
): Map<string, Array<{ kind: ReactionKind; people: ReactionRecord["user"][] }>> {
  const byItem = new Map<string, Map<ReactionKind, ReactionRecord["user"][]>>();
  for (const reaction of reactions) {
    const key = feedItemKey({ type: reaction.itemType, id: reaction.itemId });
    const kinds = byItem.get(key) ?? new Map();
    kinds.set(reaction.kind, [...(kinds.get(reaction.kind) ?? []), reaction.user]);
    byItem.set(key, kinds);
  }
  return new Map(
    [...byItem.entries()].map(([key, kinds]) => [
      key,
      REACTION_KINDS.filter((kind) => kinds.has(kind)).map((kind) => ({
        kind,
        people: kinds.get(kind) ?? [],
      })),
    ]),
  );
}
