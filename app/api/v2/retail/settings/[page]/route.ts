import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, fieldErrorResponse, successResponse } from "@/lib/api-response";
import { featureGrantHeld } from "@/lib/platform/feature-grants";
import { canRetailSessionDo, requireRetailPermission, type RetailAction, type RetailResource } from "@/lib/retail/permissions";
import { markActivityFailed } from "@/lib/activity/context";
import { readSettings, saveSettings, settingsHandler } from "@/lib/retail/settings";
import { SettingsRefused } from "@/lib/retail/settings/types";
import type { SettingsGrant } from "@/lib/retail/settings-pages/types";
import { requireRetailSession, type RetailSession } from "../../_helpers";

function settingsGrantHeld(session: NonNullable<RetailSession>, grant: SettingsGrant): boolean {
  const byFeature = featureGrantHeld(grant, session.user.enabledFeatures, session.user.role);
  if (byFeature !== null) return byFeature;
  return canRetailSessionDo(session, grant[0] as RetailResource, grant[1] as RetailAction);
}

function gateSettingsGrant(session: NonNullable<RetailSession>, grant: SettingsGrant, verb: string): NextResponse | null {
  const byFeature = featureGrantHeld(grant, session.user.enabledFeatures, session.user.role);
  if (byFeature !== null) {
    return byFeature ? null : errorResponse(`Your role cannot ${verb} these settings.`, 403);
  }
  return requireRetailPermission(session, grant[0] as RetailResource, grant[1] as RetailAction) as NextResponse | null;
}

/**
 * One settings page (00-foundations 4.10, C-14): `GET` reads every value the
 * page shows with whether this caller may change them and who last did;
 * `PATCH { changes }` saves the changed fields in one transaction with one
 * `RETAIL_SETTINGS.CHANGED`. A rule the store checks against the database
 * refuses with 409 `{ error, code }` (prices locked) or a field's 400.
 */

const patchSchema = z.object({ changes: z.record(z.string(), z.unknown()) });

export async function GET(request: NextRequest, { params }: { params: Promise<{ page: string }> }) {
  const { response, session } = await requireRetailSession(request);
  if (response || !session) return response as NextResponse;

  const { page: key } = await params;
  const handler = settingsHandler(key);
  if (!handler) return errorResponse("There is no such settings page", 404);

  const gate = gateSettingsGrant(session, handler.page.read, "view");
  if (gate) return gate;

  try {
    const canEdit = settingsGrantHeld(session, handler.page.change);
    return successResponse(await readSettings(session.user.companyId, key, canEdit));
  } catch (error) {
    console.error(`[API] GET /api/v2/retail/settings/${key} error:`, error);
    return errorResponse("These settings did not load");
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ page: string }> }) {
  const { response, session } = await requireRetailSession(request);
  if (response || !session) return response as NextResponse;

  const { page: key } = await params;
  const handler = settingsHandler(key);
  if (!handler) return errorResponse("There is no such settings page", 404);

  const gate = gateSettingsGrant(session, handler.page.change, "change");
  if (gate) return gate;

  const body = patchSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return errorResponse("Send the changed fields as { changes }", 400);

  try {
    const saved = await saveSettings(
      {
        companyId: session.user.companyId,
        userId: session.user.id,
        userName: session.user.name ?? null,
        userRole: session.user.role ?? null,
      },
      key,
      body.data.changes,
    );
    if (!saved) return errorResponse("There is no such settings page", 404);
    if (!saved.ok) return fieldErrorResponse("Validation failed", saved.fieldErrors);
    return successResponse({ values: saved.values, lastChanged: saved.lastChanged });
  } catch (error) {
    if (error instanceof SettingsRefused) {
      if (error.refusal.status === 400) {
        return fieldErrorResponse("Validation failed", { [error.refusal.field]: error.message });
      }
      markActivityFailed();
      return NextResponse.json({ error: error.message, code: error.refusal.code }, { status: 409 });
    }
    console.error(`[API] PATCH /api/v2/retail/settings/${key} error:`, error);
    return errorResponse("Nothing was saved. Try again.");
  }
}
