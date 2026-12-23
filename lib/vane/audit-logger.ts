import { prisma } from "@/lib/prisma";
import { writePlatformAuditEvent, type AuditClient } from "@/lib/audit/platform";

/**
 * Vane's decisions, on the platform's hash-chained audit trail
 * (`lib/audit/platform.ts`): every decision a person makes on a Vane action
 * is appended to the chain — who decided, what they decided on, what Vane
 * had proposed, and when — so no decision leaves a record that can be
 * edited without breaking the chain behind it.
 *
 * The event is written after the decision itself, never before it: an
 * undecided action (the 409 paths in the engine) writes nothing, so a
 * retried request cannot double-append — the same property that makes the
 * decision idempotent makes the audit idempotent.
 */

/**
 * The shape of a Vane audit payload. Bumped when what is recorded changes;
 * readers reject a payload whose schemaVersion they do not know.
 */
export const VANE_AUDIT_SCHEMA_VERSION = 1;

/** The event source: every Vane decision names where it came from. */
export const VANE_AUDIT_SOURCE = "vane" as const;

/** What a person decided, as the audit event names it. */
export type VaneDecision = "approved" | "denied" | "failed";

export type VaneDecisionAuditArgs = {
  companyId: string;
  /** The action decided on. */
  actionId: string;
  /** Who decided. Null when nobody did — a run that failed on its own is not a decision. */
  actorId: string;
  decision: VaneDecision;
  /** The operation it would run, as the registry keys it: "books.invoice.due_date". */
  kind: string;
  /** What Vane proposed, as the person approved it (their changes included). */
  params: Record<string, unknown>;
  /** What happened when it ran, or why it did not, in a line. */
  reason: string | null;
  at: Date;
};

export function vaneAuditEventType(decision: VaneDecision): string {
  return `vane.action.${decision}`;
}

/**
 * Append one decision to the company's chain. Called by the decision engine
 * (`lib/vane/actions/engine.ts`) once the decision is made and its outcome
 * is known — never on the paths that change nothing.
 */
export async function auditVaneDecision(
  args: VaneDecisionAuditArgs,
  client: AuditClient = prisma,
): Promise<void> {
  await writePlatformAuditEvent(
    {
      companyId: args.companyId,
      actorId: args.actorId,
      eventType: vaneAuditEventType(args.decision),
      entityType: "VaneAction",
      entityId: args.actionId,
      reason: args.reason ?? undefined,
      payload: {
        source: VANE_AUDIT_SOURCE,
        schemaVersion: VANE_AUDIT_SCHEMA_VERSION,
        kind: args.kind,
        params: args.params,
        decisionAt: args.at.toISOString(),
      },
    },
    client,
  );
}