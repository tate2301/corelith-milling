import { describe, expect, it } from "vitest";

import { feedItemKey, groupReactions } from "./feed";

const user = (id: string) => ({ id, name: id.toUpperCase() });

describe("groupReactions", () => {
  it("groups an item's reactions by kind, in the picker's order", () => {
    const grouped = groupReactions([
      { itemType: "ACTIVITY", itemId: "a1", kind: "DONE", user: user("u1") },
      { itemType: "ACTIVITY", itemId: "a1", kind: "LIKE", user: user("u2") },
      { itemType: "ACTIVITY", itemId: "a1", kind: "LIKE", user: user("u1") },
      { itemType: "COMMENT", itemId: "c1", kind: "LOVE", user: user("u3") },
    ]);
    expect(grouped.get("ACTIVITY:a1")).toEqual([
      { kind: "LIKE", people: [user("u2"), user("u1")] },
      { kind: "DONE", people: [user("u1")] },
    ]);
    expect(grouped.get("COMMENT:c1")).toEqual([{ kind: "LOVE", people: [user("u3")] }]);
  });

  it("keeps items of different types apart even when their ids match", () => {
    expect(feedItemKey({ type: "TASK", id: "x" })).not.toBe(feedItemKey({ type: "VISIT", id: "x" }));
  });
});
