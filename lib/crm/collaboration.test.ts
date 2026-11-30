import { describe, expect, it } from "vitest";

import {
  COLLAB_ENTITIES,
  collabRecordPath,
  commentAudience,
  commentRecordColumns,
  commentRecordWhere,
  createCommentSchema,
  isValidParent,
} from "./collaboration";

describe("comment record mapping", () => {
  /**
   * S-4.2: the five CRM types still map to their column, and the school types
   * map to nothing, because no column was ever added for them. Their subject is
   * carried by `(subjectType, subjectId)` — see `lib/records/subject.ts`.
   */
  const ENTITIES_WITH_A_LEGACY_COLUMN = ["LEAD", "DEAL", "COMPANY", "PERSON", "SITE"] as const;

  it("sets exactly one column for a CRM record type", () => {
    for (const entity of ENTITIES_WITH_A_LEGACY_COLUMN) {
      const columns = commentRecordColumns({ entity, recordId: "r-1" });
      expect(Object.values(columns).filter(Boolean)).toEqual(["r-1"]);
    }
  });

  it("sets no column for a school record type", () => {
    for (const entity of ["STUDENT", "GUARDIAN", "TEACHER", "CLASS", "SUBJECT", "HOSTEL"] as const) {
      expect(commentRecordColumns({ entity, recordId: "r-1" })).toEqual({});
    }
  });

  it("pins the other columns to null so a shared id can't cross record types", () => {
    const where = commentRecordWhere({ entity: "DEAL", recordId: "r-1" });
    expect(where).toEqual({
      leadId: null,
      dealId: "r-1",
      clientId: null,
      personId: null,
      siteId: null,
    });
  });

  it("links every record type somewhere real", () => {
    // Now delegated to the record-type registry, so a school record links into
    // /schools/... rather than a /crm/... page it does not have. The assertion is
    // that EVERY type resolves, which is what a notification deep link needs.
    for (const entity of COLLAB_ENTITIES) {
      // `/management/...` is in the alternation because the academic ladder
      // (classes, subjects, years, periods) moved into Management > Master
      // Data. The registry moved with it and these links followed, which is
      // the whole point of routing through it — the old `/schools/...` paths
      // still redirect, so nothing that was written down has broken.
      expect(collabRecordPath({ entity, recordId: "r-1" })).toMatch(
        /^\/(crm|schools|management)\/[a-z/-]+\/r-1$/,
      );
    }
  });
});

describe("isValidParent", () => {
  const base = {
    id: "c-1",
    parentId: null,
    leadId: null,
    dealId: "d-1",
    clientId: null,
    personId: null,
    siteId: null,
  };
  const record = { entity: "DEAL", recordId: "d-1" } as const;

  it("accepts a top-level comment on the same record", () => {
    expect(isValidParent(base, record)).toBe(true);
  });

  it("refuses a reply to a reply", () => {
    expect(isValidParent({ ...base, parentId: "c-0" }, record)).toBe(false);
  });

  it("refuses a parent from a different record", () => {
    expect(isValidParent({ ...base, dealId: "d-2" }, record)).toBe(false);
  });

  it("refuses a missing parent", () => {
    expect(isValidParent(null, record)).toBe(false);
  });
});

describe("commentAudience", () => {
  it("skips the author and anyone already mentioned", () => {
    const audience = commentAudience({
      followerIds: ["a", "b", "c"],
      participantIds: ["c", "d"],
      mentionedIds: ["b"],
      authorId: "a",
    });
    expect(audience.sort()).toEqual(["c", "d"]);
  });

  it("notifies each person once", () => {
    const audience = commentAudience({
      followerIds: ["x", "x"],
      participantIds: ["x"],
      mentionedIds: [],
      authorId: "author",
    });
    expect(audience).toEqual(["x"]);
  });

  it("is empty when the author is talking to themselves", () => {
    expect(
      commentAudience({
        followerIds: ["a"],
        participantIds: ["a"],
        mentionedIds: [],
        authorId: "a",
      }),
    ).toEqual([]);
  });
});

describe("createCommentSchema — a comment about one feed item", () => {
  const base = { entity: "DEAL", recordId: "4b3c5e0a-2f1d-4a7e-9c1b-1f2e3d4c5b6a", body: "Paid in cash" };

  it("takes the feed item it is about", () => {
    expect(createCommentSchema.parse({ ...base, anchor: { type: "DOCUMENT", id: "doc-1" } }).anchor).toEqual({
      type: "DOCUMENT",
      id: "doc-1",
    });
  });

  it("refuses a reply that names a feed item of its own", () => {
    expect(
      createCommentSchema.safeParse({
        ...base,
        parentId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
        anchor: { type: "ACTIVITY", id: "a1" },
      }).success,
    ).toBe(false);
  });

  it("refuses a feed item of a kind the feed does not have", () => {
    expect(createCommentSchema.safeParse({ ...base, anchor: { type: "INVOICE", id: "x" } }).success).toBe(false);
  });
});
