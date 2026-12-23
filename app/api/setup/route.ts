import { NextRequest, NextResponse } from "next/server";

import type { Vertical } from "@prisma/client";
import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { readSetup, type SetupTrackId } from "@/lib/setup/tracks";

/**
 * Guided setup (`/setup`): the tracks the workspace runs, read from its
 * records (SU-Principles 05).
 *
 * `GET` answers every track's state — steps, done, next, minutes — for the
 * workspace the session belongs to. `POST` records the Start flow's picks
 * ("What you run"): the verticals the owner chose become the workspace's
 * own, which is what names the tracks the hub draws.
 *
 * An organisational administrator alone: setup walks the owner (rule 01 —
 * "Setup ends at the first trade"), and the owner is who the workspace's
 * admins are.
 */
export async function GET(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;
    if (!isOrgAdminRole(session.user.role)) {
      return errorResponse("Insufficient permissions to view setup", 403);
    }
    return successResponse({ tracks: await readSetup(session.user.companyId) });
  } catch {
    return errorResponse("Could not read setup", 500);
  }
}

/**
 * The Start flow's write (SU-Start 1): which of the seven the workspace runs.
 * The tracks are the board's own words; the verticals are what the platform
 * prices and the sidebar reads (`lib/platform/verticals.ts`).
 */
const TRACK_TO_VERTICAL: Record<SetupTrackId, Vertical> = {
  shop: "RETAIL",
  payroll: "PAYROLL",
  school: "SCHOOLS",
  gold: "GOLD",
  workshop: "WORKSHOP",
  sales: "CRM",
  general: "GENERAL",
};

export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;
    if (!isOrgAdminRole(session.user.role)) {
      return errorResponse("Insufficient permissions to change setup", 403);
    }

    const body = (await request.json().catch(() => null)) as { verticals?: unknown } | null;
    const wanted = Array.isArray(body?.verticals) ? body!.verticals : null;
    if (!wanted || wanted.length === 0) return errorResponse("Pick at least one", 400);
    const picks = (wanted as string[]).map((pick) => TRACK_TO_VERTICAL[pick as SetupTrackId]);
    if (picks.some((pick, index) => !pick || !(wanted as string[])[index]!.trim())) {
      return errorResponse("Not a track this workspace could run", 400);
    }

    const { prisma } = await import("@/lib/prisma");
    const companyId = session.user.companyId;
    // The picks are the workspace's own: replace the verticals with them.
    await prisma.companyVertical.deleteMany({ where: { companyId } });
    for (const vertical of picks) {
      if (!vertical) continue;
      await prisma.companyVertical.create({ data: { companyId, vertical } });
    }
    return successResponse({ tracks: await readSetup(companyId) });
  } catch {
    return errorResponse("The picks did not go through", 500);
  }
}