import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { errorResponse, successResponse } from "@/lib/api-response";
import { MILL_GROUPS } from "@/lib/milling/access/groups";
import { alignCoreRole } from "@/lib/milling/access/people";
import { listMillMembers, MillMembershipError, setMillGroups } from "@/lib/milling/access/membership";
import { requireMill } from "@/lib/milling/access/server";
import { prisma } from "@/lib/prisma";

/** The mill's groups and everyone's place in them. */
export async function GET(request: NextRequest) {
  const context = await requireMill(request, "settings.manage");
  if (context instanceof NextResponse) return context;
  const members = await listMillMembers(prisma, context.companyId);
  return successResponse({ groups: MILL_GROUPS, members });
}

const OWNER_ONLY_GROUPS = ["MANAGEMENT", "ACCOUNTANT", "AUDITOR"];

const body = z.object({ userId: z.string().uuid(), groups: z.array(z.string()).max(MILL_GROUPS.length) });

/** Put one person in exactly the groups given. */
export async function PUT(request: NextRequest) {
  const context = await requireMill(request, "settings.manage");
  if (context instanceof NextResponse) return context;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Send a userId and the list of groups.", 400);
  // The groups that need a higher sign-in role (Management, Accountant, Outside
  // accountant) are the owner's to give; a manager may place people in the rest.
  if (context.session.user.role !== "SUPERADMIN" && parsed.data.groups.some((code) => OWNER_ONLY_GROUPS.includes(code))) {
    return errorResponse("Only the owner can add someone to Management, Accountant or Outside accountant.", 403);
  }
  try {
    const groups = await setMillGroups(prisma, {
      companyId: context.companyId,
      actorId: context.userId,
      userId: parsed.data.userId,
      groups: parsed.data.groups,
    });
    const role = await alignCoreRole(prisma, { companyId: context.companyId, actorId: context.userId, userId: parsed.data.userId, groups });
    return successResponse({ userId: parsed.data.userId, groups, role });
  } catch (error) {
    if (error instanceof MillMembershipError) return errorResponse(error.message, 400);
    throw error;
  }
}
