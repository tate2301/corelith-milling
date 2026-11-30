/**
 * Migration witness for `20261126090000_crm_feed_reactions_and_threads`.
 *
 * A reaction goes with its workspace and its person; one of each kind per
 * person per feed item; a record's reactions are read in one indexed query;
 * a comment can name the feed item it is about; and the table is under row
 * security like CrmComment.
 */
import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";

const onDelete = async (table: string, column: string) =>
  (
    await prisma.$queryRaw<Array<{ rule: string }>>`
      SELECT rc.delete_rule AS rule FROM information_schema.referential_constraints rc
      JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = rc.constraint_name
      WHERE kcu.table_name = ${table} AND kcu.column_name = ${column}`
  )[0]?.rule ?? null;

const indexDef = async (name: string) =>
  (
    await prisma.$queryRaw<Array<{ def: string }>>`
      SELECT indexdef AS def FROM pg_indexes WHERE indexname = ${name}`
  )[0]?.def ?? null;

describe("CRM feed reactions and item threads, as stored", () => {
  it("goes with the workspace and the person who reacted", async () => {
    expect(await onDelete("CrmReaction", "companyId")).toBe("CASCADE");
    expect(await onDelete("CrmReaction", "userId")).toBe("CASCADE");
  });

  it("takes one of each kind per person per item", async () => {
    const def = await indexDef("CrmReaction_itemType_itemId_userId_kind_key");
    expect(def).toContain("UNIQUE");
    expect(def).toContain('("itemType", "itemId", "userId", kind)');
  });

  it("reads a record's reactions by the record", async () => {
    expect(await indexDef("CrmReaction_companyId_subjectType_subjectId_idx")).toContain(
      '("companyId", "subjectType", "subjectId")',
    );
  });

  it("names the five reactions and the kinds of feed item", async () => {
    const [kinds] = await prisma.$queryRaw<Array<{ reaction: string; item: string }>>`
      SELECT enum_range(NULL::"CrmReactionKind")::text AS reaction, enum_range(NULL::"CrmFeedItemType")::text AS item`;
    expect(kinds).toEqual({
      reaction: "{LIKE,LOVE,DONE,SEEN,IDEA}",
      item: "{ACTIVITY,COMMENT,DOCUMENT,VISIT,TASK,RECORD}",
    });
  });

  it("lets a comment name the feed item it is about, and finds an item's thread by it", async () => {
    const columns = await prisma.$queryRaw<Array<{ column_name: string; is_nullable: string }>>`
      SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_name = 'CrmComment' AND column_name IN ('anchorType', 'anchorId') ORDER BY column_name`;
    expect(columns).toEqual([
      { column_name: "anchorId", is_nullable: "YES" },
      { column_name: "anchorType", is_nullable: "YES" },
    ]);
    expect(await indexDef("CrmComment_companyId_anchorType_anchorId_idx")).toContain(
      '("companyId", "anchorType", "anchorId")',
    );
  });

  it("is under row security like CrmComment", async () => {
    const [table] = await prisma.$queryRaw<Array<{ relrowsecurity: boolean }>>`
      SELECT relrowsecurity FROM pg_class WHERE relname = 'CrmReaction'`;
    expect(table?.relrowsecurity).toBe(true);
    const policies = await prisma.$queryRaw<Array<{ policyname: string }>>`
      SELECT policyname FROM pg_policies WHERE tablename = 'CrmReaction' ORDER BY policyname`;
    expect(policies.map((row) => row.policyname)).toEqual(["app_all", "explore_workspace", "vane_workspace"]);
  });
});
