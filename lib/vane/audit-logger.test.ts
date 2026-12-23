/**
 * Vane's decision audit against the test database, with a stand-in action:
 * every decision appends to the platform's hash-chained audit trail — actor,
 * source, schema version, what was proposed and when — and a retried request
 * cannot append twice, because a decided action is refused before the audit
 * is written (WK-vane; P8-04).
 */
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import type { AuthenticatedSession } from "@/lib/auth-core/types";
import { prisma } from "@/lib/prisma";

import { auditVaneDecision, VANE_AUDIT_SCHEMA_VERSION, VANE_AUDIT_SOURCE, vaneAuditEventType } from "./audit-logger";
import { decideAction, proposeActions, type ApproverContext } from "./actions/engine";
import type { Operation } from "@/lib/operations/types";
import { OperationRefused } from "@/lib/operations/types";

const suffix = randomUUID().slice(0, 8);
const ids = { company: "", other: "", user: "", cashier: "", item: "" };

/** One money-risk operation: what the approvals queue waits on. */
const sendMoney = {
  key: "test.pay.send",
  product: "test",
  name: "Send a payment",
  risk: "money",
  description: "Sends money.",
  input: z.object({ to: z.string(), amount: z.number() }),
  fields: [],
  verb: () => "Send it",
  title: (p: { to: string; amount: number }) => `Send $${p.amount} to ${p.to}`,
  target: () => "/test",
  authorize: () => null,
  async run() {
    return "Sent.";
  },
} satisfies Operation<{ to: string; amount: number }>;

const registry = [sendMoney] as unknown as readonly Operation<never>[];

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `Vane audit ${suffix}`, slug: `vane-audit-${suffix}` } });
  const other = await prisma.company.create({ data: { name: `Vane audit other ${suffix}`, slug: `vane-audit-other-${suffix}` } });
  const user = await prisma.user.create({
    data: { email: `rudo-${suffix}@audit.test`, name: "Rudo", password: "x", role: "MANAGER", companyId: company.id },
  });
  const cashier = await prisma.user.create({
    data: { email: `tariro-${suffix}@audit.test`, name: "Tariro", password: "x", role: "CASHIER", companyId: company.id },
  });
  const item = await prisma.vaneItem.create({
    data: {
      companyId: company.id,
      kind: "ISSUE",
      sourceModule: "books",
      headline: "A supplier is owed.",
      body: "It needs you.",
      action: {},
    },
  });
  Object.assign(ids, { company: company.id, other: other.id, user: user.id, cashier: cashier.id, item: item.id });
});

afterAll(async () => {
  await prisma.vaneAction.deleteMany({ where: { companyId: { in: [ids.company, ids.other] } } });
  await prisma.platformAuditEvent.deleteMany({ where: { companyId: { in: [ids.company, ids.other] } } });
  await prisma.vaneItem.deleteMany({ where: { companyId: { in: [ids.company, ids.other] } } });
  await prisma.user.deleteMany({ where: { id: { in: [ids.user, ids.cashier] } } });
  await prisma.company.deleteMany({ where: { id: { in: [ids.company, ids.other] } } });
});

const context = (role = "MANAGER", userId = ids.user): ApproverContext => ({
  companyId: ids.company,
  userId,
  role,
  session: { user: { id: userId, companyId: ids.company, role } } as unknown as AuthenticatedSession,
  requestUrl: "http://vane.test/api/vane/actions/x",
});

const proposed = async () => {
  const { proposed: rows } = await proposeActions(
    prisma,
    { companyId: ids.company, itemId: ids.item },
    [{ kind: "test.pay.send", params: { to: "Afdis", amount: 120 } }],
    registry,
  );
  return rows[0]!.id;
};

describe("auditVaneDecision", () => {
  it("records actor, source, schema version, what was proposed and when", async () => {
    const at = new Date("2026-12-02T08:30:00Z");
    await auditVaneDecision({
      companyId: ids.company,
      actionId: "action-1",
      actorId: ids.user,
      decision: "approved",
      kind: "test.pay.send",
      params: { to: "Afdis", amount: 120 },
      reason: "Sent.",
      at,
    });

    const rows = await prisma.platformAuditEvent.findMany({
      where: { companyId: ids.company, entityType: "VaneAction" },
      orderBy: { createdAt: "asc" },
    });
    expect(rows.length).toBeGreaterThan(0);
    const last = rows.at(-1)!;
    expect(last.eventType).toBe(vaneAuditEventType("approved"));
    expect(last.actor).toBe(ids.user);
    expect(last.entityId).toBe("action-1");
    expect(last.reason).toBe("Sent.");
    const payload = JSON.parse(last.payloadJson ?? "{}") as Record<string, unknown>;
    expect(payload.source).toBe(VANE_AUDIT_SOURCE);
    expect(payload.schemaVersion).toBe(VANE_AUDIT_SCHEMA_VERSION);
    expect(payload.kind).toBe("test.pay.send");
    expect(payload.params).toEqual({ to: "Afdis", amount: 120 });
    expect(payload.decisionAt).toBe(at.toISOString());
  });
});

describe("the decision engine, audited", () => {
  it("appends one audit event per decision, never one for a refusal", async () => {
    const actionId = await proposed();

    const outcome = await decideAction(prisma, context(), actionId, { approve: true }, registry);
    expect(outcome.ok).toBe(true);

    const events = await prisma.platformAuditEvent.findMany({
      where: { companyId: ids.company, entityType: "VaneAction", entityId: actionId },
    });
    expect(events.map((event) => event.eventType)).toEqual(["vane.action.approved"]);

    // The retried request — a timeout that never reached the client — is
    // refused, and appends nothing.
    const retry = await decideAction(prisma, context(), actionId, { approve: true }, registry);
    expect(retry).toMatchObject({ ok: false, status: 409 });
    const still = await prisma.platformAuditEvent.findMany({
      where: { companyId: ids.company, entityType: "VaneAction", entityId: actionId },
    });
    expect(still.map((event) => event.eventType)).toEqual(["vane.action.approved"]);
  });

  it("audits a denial as a decision, once, and a failed run as failed", async () => {
    const deniedId = await proposed();
    const denied = await decideAction(prisma, context(), deniedId, { approve: false }, registry);
    expect(denied.ok).toBe(true);
    const deniedRetry = await decideAction(prisma, context(), deniedId, { approve: false }, registry);
    expect(deniedRetry).toMatchObject({ ok: false, status: 409 });

    const failedId = await proposed();
    const failer = {
      ...sendMoney,
      async run() {
        throw new OperationRefused("The bank is closed.");
      },
    } as unknown as Operation<never>;
    const failed = await decideAction(prisma, context(), failedId, { approve: true }, [failer] as unknown as readonly Operation<never>[]);
    expect(failed.ok).toBe(true);

    const events = await prisma.platformAuditEvent.findMany({
      where: { companyId: ids.company, entityType: "VaneAction", entityId: { in: [deniedId, failedId] } },
      orderBy: { createdAt: "asc" },
    });
    const byId = new Map(events.map((event) => [event.entityId!, event.eventType]));
    expect(byId.get(deniedId)).toBe("vane.action.denied");
    expect(byId.get(failedId)).toBe("vane.action.failed");
    // One event each: the retries appended nothing.
    expect(events.length).toBe(2);
  });
});

describe("the approvals queue (P8-03)", () => {
  // Its own card: the engine tests above decide their actions, and a card whose
  // actions are all decided is taken further (`closeCardWhenDone`), so the
  // queue's card has to be one nothing else touches.
  let queueItem = "";

  it("queues a high-stakes proposal for the card's audience, and never a low-stakes one", async () => {
    const { myWork } = await import("@/lib/work/my-work");
    const item = await prisma.vaneItem.create({
      data: {
        companyId: ids.company,
        kind: "ISSUE",
        sourceModule: "books",
        headline: "A bank line is waiting.",
        body: "It needs you.",
        action: {},
      },
    });
    queueItem = item.id;
    const who = {
      companyId: ids.company,
      userId: ids.user,
      role: "MANAGER",
      session: { user: { role: "MANAGER" } },
      now: new Date("2026-12-02T08:30:00Z"),
    };

    // A real money-risk proposal waits on this person's yes.
    const { proposed: rows } = await proposeActions(prisma, { companyId: ids.company, itemId: queueItem }, [
      { kind: "books.bank.accept", params: { lineIds: ["line-1"] } },
    ]);
    const moneyId = rows[0]!.id;

    const withMoney = await myWork(prisma, who);
    expect(withMoney.needsYou.some((row) => row.key.startsWith("vane-action-"))).toBe(true);
    expect(withMoney.counts.approvals).toBeGreaterThan(0);

    // Another workspace's rows never show.
    const otherWorkspace = await myWork(prisma, { ...who, companyId: ids.other });
    expect(otherWorkspace.needsYou).toEqual([]);

    // Decided, it leaves the queue — and its denial is audited like any decision.
    const denied = await decideAction(prisma, context(), moneyId, { approve: false });
    expect(denied.ok).toBe(true);
    const decidedView = await myWork(prisma, who);
    expect(decidedView.needsYou.some((row) => row.key.startsWith("vane-action-"))).toBe(false);
  });

  it("leaves a change-risk proposal on its card, out of the approvals queue", async () => {
    const { myWork } = await import("@/lib/work/my-work");
    // A real change-risk proposal (Books' due date) on a fresh card: resolved by
    // the registry, but low-stakes — the queue leaves it to the card it hangs on.
    const item = await prisma.vaneItem.create({
      data: {
        companyId: ids.company,
        kind: "ISSUE",
        sourceModule: "books",
        headline: "An invoice has no due date.",
        body: "It needs you.",
        action: {},
      },
    });
    await proposeActions(prisma, { companyId: ids.company, itemId: item.id }, [
      { kind: "books.invoice.due_date", params: { invoiceId: "inv-1", invoiceNumber: "INV-0142", dueDate: "2026-12-15" } },
    ]);

    const view = await myWork(prisma, {
      companyId: ids.company,
      userId: ids.user,
      role: "MANAGER",
      session: { user: { role: "MANAGER" } },
      now: new Date("2026-12-02T08:30:00Z"),
    });
    expect(view.needsYou.some((row) => row.key.startsWith("vane-action-"))).toBe(false);
  });
});