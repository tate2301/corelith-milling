import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { navBadges } from "@/lib/nav/badges";
import { prisma } from "@/lib/prisma";

/**
 * The figures beside the sidebar's rows that no module owns (P7-02): My
 * work's count of what needs this person. Same shape as the module badge
 * endpoints (`/api/v2/retail/nav/badges`, `/api/books/nav`) so the shell
 * merges it the same way: `{ badges: { "/work": "3" } }`, or no key at all
 * when nothing waits.
 */
export async function GET(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;

    const badges = await navBadges(prisma, {
      companyId: session.user.companyId,
      userId: session.user.id,
      role: session.user.role,
      now: new Date(),
    });
    return successResponse({ badges });
  } catch (error) {
    console.error("[API] GET /api/nav/badges error:", error);
    return errorResponse("The counts did not load");
  }
}