import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { collabRecordSchema } from "@/lib/crm/collaboration";
import { FEED_ITEM_TYPES, REACTION_KINDS } from "@/lib/crm/feed";
import { subjectFromEntity } from "@/lib/records/subject";
import { crmRecordExists } from "../_helpers";

const toggleSchema = collabRecordSchema.extend({
  item: z.object({ type: z.enum(FEED_ITEM_TYPES), id: z.string().trim().min(1).max(120) }),
  kind: z.enum(REACTION_KINDS),
});

/** Every reaction on one record's feed. */
export async function GET(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;

    const { searchParams } = new URL(request.url);
    const parsed = collabRecordSchema.safeParse({
      entity: searchParams.get("entity"),
      recordId: searchParams.get("recordId"),
    });
    if (!parsed.success) return errorResponse("A record is required", 400);
    const subject = subjectFromEntity(parsed.data.entity, parsed.data.recordId);
    if (!subject) return errorResponse("A record is required", 400);

    const reactions = await prisma.crmReaction.findMany({
      where: { companyId: session.user.companyId, subjectType: subject.type, subjectId: subject.id },
      select: {
        itemType: true,
        itemId: true,
        kind: true,
        user: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    return successResponse(reactions);
  } catch (error) {
    console.error("[API] GET /api/v2/crm/reactions error:", error);
    return errorResponse("Failed to fetch reactions");
  }
}

/**
 * React to one feed item, or take the reaction back: the same press does
 * both, the way the chip under the item behaves.
 */
export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;
    const companyId = session.user.companyId;

    const data = toggleSchema.parse(await request.json());
    const subject = subjectFromEntity(data.entity, data.recordId);
    if (!subject) return errorResponse("A record is required", 400);
    if (!(await crmRecordExists(companyId, { entity: data.entity, recordId: data.recordId }))) {
      return errorResponse("Record not found", 404);
    }

    const key = {
      itemType: data.item.type,
      itemId: data.item.id,
      userId: session.user.id,
      kind: data.kind,
    };
    const existing = await prisma.crmReaction.findUnique({
      where: { itemType_itemId_userId_kind: key },
      select: { id: true, companyId: true },
    });

    if (existing) {
      if (existing.companyId !== companyId) return errorResponse("Record not found", 404);
      await prisma.crmReaction.delete({ where: { id: existing.id } });
      return successResponse({ reacted: false });
    }

    await prisma.crmReaction.create({
      data: { ...key, companyId, subjectType: subject.type, subjectId: subject.id },
    });
    return successResponse({ reacted: true }, 201);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse("Validation failed", 400, error.issues);
    console.error("[API] POST /api/v2/crm/reactions error:", error);
    return errorResponse("Failed to save the reaction");
  }
}
