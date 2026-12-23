/**
 * My work (/work): the one list of what needs this person, against the test
 * database — a person sees only their own tasks and reports, only the
 * approvals the retail permission matrix lets them decide, and only the Vane
 * cards addressed to them; another workspace's rows never show. Five tasks,
 * five users per role (WK-mywork; BM-map's personas).
 */
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { navBadges } from "@/lib/nav/badges";
import { myWork, workTabFrom } from "@/lib/work/my-work";

const suffix = randomUUID().slice(0, 8);
const ids = { company: "", other: "", manager: "", cashier: "", teacher: "", bursar: "", rep: "" };
const NOW = new Date("2026-12-01T09:00:00Z");

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `My work ${suffix}`, slug: `my-work-${suffix}` } });
  const other = await prisma.company.create({ data: { name: `My work other ${suffix}`, slug: `my-work-other-${suffix}` } });
  const users = await Promise.all(
    (
      [
        { email: `manager-${suffix}@work.test`, name: "Rudo Mugabe", role: "MANAGER" },
        { email: `cashier-${suffix}@work.test`, name: "Tendai Mahachi", role: "CASHIER" },
        { email: `teacher-${suffix}@work.test`, name: "Farai Chikwanha", role: "TEACHER" },
        { email: `bursar-${suffix}@work.test`, name: "Vimbai Nyathi", role: "BURSAR" },
        { email: `rep-${suffix}@work.test`, name: "Nyasha Gora", role: "SALES_REP" },
      ] as const
    ).map((user) => prisma.user.create({ data: { ...user, password: "x", companyId: company.id } })),
  );
  Object.assign(ids, {
    company: company.id,
    other: other.id,
    manager: users[0]!.id,
    cashier: users[1]!.id,
    teacher: users[2]!.id,
    bursar: users[3]!.id,
    rep: users[4]!.id,
  });

  // Five tasks across five owners: two for the manager (one overdue, one
  // upcoming), one each for the cashier and the teacher, one unassigned.
  const task = (assignedToId: string | null, days: number, title: string) =>
    prisma.crmTask.create({
      data: {
        companyId: company.id,
        title,
        dueAt: new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000),
        ...(assignedToId ? { assignedToId } : {}),
      },
    });
  await Promise.all([
    task(ids.manager, -2, "Ring Tawanda about the quote"),
    task(ids.manager, 3, "Draft the February visit plan"),
    task(ids.cashier, 1, "Cash up the till"),
    task(ids.teacher, 0, "Mark the register"),
    task(null, 2, "Follow up the lay-by"),
  ]);
  // A task in the other workspace, never to show for ours.
  await prisma.crmTask.create({
    data: { companyId: other.id, title: "Not yours", dueAt: NOW },
  });

  // Today's report for the manager, unsent; one sent yesterday for the cashier.
  await prisma.crmDailyReport.create({
    data: { companyId: company.id, userId: ids.manager, reportDate: new Date("2026-12-01"), summary: {} },
  });
  await prisma.crmDailyReport.create({
    data: {
      companyId: company.id,
      userId: ids.cashier,
      reportDate: new Date("2026-11-30"),
      sentAt: NOW,
      summary: {},
    },
  });

  // Vane cards: one for everyone, one for the teacher alone, one for another
  // person alone, one for another role alone — each sees exactly theirs.
  const card = (data: Record<string, unknown>) =>
    prisma.vaneItem.create({
      data: {
        companyId: company.id,
        kind: "ISSUE",
        sourceModule: "crm",
        headline: String(data.headline ?? "A finding"),
        body: "It needs you.",
        action: {},
        status: "OPEN",
        ...data,
      } as never,
    });
  await Promise.all([
    card({ headline: "Everyone's finding" }),
    card({ headline: "The teacher's finding", audienceUserId: ids.teacher }),
    card({ headline: "Somebody else's finding", audienceUserId: ids.rep }),
    card({ headline: "The manager's role finding", audienceRole: "MANAGER" }),
  ]);

  // A decision on the record, so Decided has a row.
  await prisma.approvalAction.create({
    data: {
      companyId: company.id,
      entityType: "PAYROLL_RUN",
      entityId: "run-1",
      action: "APPROVE",
      actedById: ids.manager,
      actedAt: NOW,
    },
  });
});

afterAll(async () => {
  await prisma.crmTask.deleteMany({ where: { companyId: { in: [ids.company, ids.other] } } });
  await prisma.crmDailyReport.deleteMany({ where: { companyId: { in: [ids.company, ids.other] } } });
  await prisma.vaneItem.deleteMany({ where: { companyId: { in: [ids.company, ids.other] } } });
  await prisma.approvalAction.deleteMany({ where: { companyId: { in: [ids.company, ids.other] } } });
  await prisma.user.deleteMany({ where: { id: { in: [ids.manager, ids.cashier, ids.teacher, ids.bursar, ids.rep] } } });
  await prisma.company.deleteMany({ where: { id: { in: [ids.company, ids.other] } } });
});

const who = (userId: string, role: string) => ({
  companyId: ids.company,
  userId,
  role,
  session: { user: { role } },
  now: NOW,
});

describe("myWork", () => {
  it("shows a person their own tasks, overdue first as urgent, never another workspace's", async () => {
    const manager = await myWork(prisma, who(ids.manager, "MANAGER"));
    expect(manager.tasks.map((row) => row.title)).toEqual(["Ring Tawanda about the quote", "Draft the February visit plan"]);
    expect(manager.tasks[0]!.urgent).toBe(true);
    expect(manager.tasks[1]!.urgent).toBe(false);

    const cashier = await myWork(prisma, who(ids.cashier, "CASHIER"));
    expect(cashier.tasks.map((row) => row.title)).toEqual(["Cash up the till"]);
    expect(cashier.tasks[0]!.urgent).toBe(false);
  });

  it("counts each tab on what it holds, never a total nobody can act on", async () => {
    const manager = await myWork(prisma, who(ids.manager, "MANAGER"));
    expect(manager.counts.tasks).toBe(2);
    // Today: the overdue task and the unsent report. The upcoming task is not today's.
    expect(manager.today.map((row) => row.source).sort()).toEqual(["report", "task"]);
    expect(manager.reports.length).toBe(1);
    expect(manager.reports[0]!.detail).toBe("Needs your sign-off");
  });

  it("gives each persona exactly their own Vane cards, nobody else's", async () => {
    const manager = await myWork(prisma, who(ids.manager, "MANAGER"));
    const teacher = await myWork(prisma, who(ids.teacher, "TEACHER"));
    const rep = await myWork(prisma, who(ids.rep, "SALES_REP"));

    expect(manager.vaneFound.map((row) => row.title).sort()).toEqual(["Everyone's finding", "The manager's role finding"]);
    expect(teacher.vaneFound.map((row) => row.title).sort()).toEqual(["Everyone's finding", "The teacher's finding"]);
    // A sales rep sees only the cards addressed to them (audienceFilter).
    expect(rep.vaneFound.map((row) => row.title)).toEqual(["Somebody else's finding"]);
  });

  it("lists what this workspace decided, in the words Decided uses", async () => {
    const view = await myWork(prisma, who(ids.bursar, "BURSAR"));
    expect(view.decided.map((row) => row.title)).toEqual(["Approved a pay run"]);
  });

  it("runs only the approval providers the caller may approve under", async () => {
    // A teacher holds none of the retail permissions the waiting providers
    // require, so nothing waits for them — the same gate the page has.
    const teacher = await myWork(prisma, who(ids.teacher, "TEACHER"));
    expect(teacher.needsYou).toEqual([]);
    expect(teacher.counts.approvals).toBe(0);
  });
});

describe("workTabFrom", () => {
  it("opens Inbox by default and reads ?tab=, the canonical spelling", () => {
    expect(workTabFrom({})).toBe("inbox");
    expect(workTabFrom({ tab: "tasks" })).toBe("tasks");
    expect(workTabFrom({ tab: "approvals" })).toBe("approvals");
    expect(workTabFrom({ tab: "reports" })).toBe("reports");
    expect(workTabFrom({ tab: "decided" })).toBe("decided");
  });

  it("still reads the phase-1 stub's spellings", () => {
    expect(workTabFrom({ view: "daily-reports" })).toBe("reports");
    expect(workTabFrom({ view: "reminders" })).toBe("tasks");
    expect(workTabFrom({ view: "tasks" })).toBe("tasks");
    expect(workTabFrom({ tab: ["reports", "tasks"] })).toBe("reports");
  });
});

describe("navBadges", () => {
  it("counts only what needs the person, and leaves the row bare when nothing does", async () => {
    const manager = await navBadges(prisma, who(ids.manager, "MANAGER"));
    // The overdue task, today's unsent report, two Vane cards.
    expect(manager).toEqual({ "/work": "4" });

    const nobody = await navBadges(prisma, {
      companyId: ids.other,
      userId: ids.manager,
      role: "MANAGER",
      session: { user: { role: "MANAGER" } },
      now: NOW,
    });
    expect(nobody).toEqual({});
  });
});