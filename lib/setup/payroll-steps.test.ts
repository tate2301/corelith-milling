/**
 * The payroll track's setup writes (SU-Payroll-1/2/3), against a real Postgres.
 *
 * The figures the run asserts are hand-worked from the seeded Zimbabwe pack
 * (`lib/hr/statutory/zimbabwe-pack.ts`): the USD band table
 * (0–100 at 0%, 100.01–300 at 20% less 20, …), NSSA at 4.5% of insurable
 * earnings capped at 700, and the AIDS levy at 3% of the PAYE after credits.
 * A mocked client would prove the mocks — the whole point is that the write
 * path and the engine agree with the circular.
 *
 * Run: DATABASE_URL_TEST="postgresql://huchu:huchu@localhost:54329/huchu_test" \
 *      npx vitest run lib/setup/payroll-steps.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";

import { prisma } from "@/lib/prisma";
import {
  correctPayeBand,
  createAndApproveRun,
  openPeriod,
  payOutCash,
  payrollDoneSummary,
  SetupStepRefusal,
  writeCycleAndTax,
  writeEmployee,
  writePayProfile,
} from "./payroll-steps";

const suite = crypto.randomUUID().slice(0, 8);

let companyId: string;
let managerId: string;
let secondManagerId: string;
let faraiId: string;
let chipoId: string;

beforeAll(async () => {
  const company = await prisma.company.create({
    data: {
      id: `setup-pay-${suite}`,
      name: `Setup Payroll ${suite}`,
      slug: `setup-pay-${suite}`,
      tenantStatus: "ACTIVE",
      workspaceProfile: "GENERAL",
      product: "CORELITH",
      isProvisioned: true,
      payrollCycle: "MONTHLY",
    },
    select: { id: true },
  });
  companyId = company.id;

  // The approver, and the second person the cash needs (SU-Gaps #6).
  const manager = await prisma.user.create({
    data: {
      email: `manager-${suite}@shop.test`,
      name: "Rudo Moyo",
      role: "MANAGER",
      companyId,
    },
    select: { id: true },
  });
  managerId = manager.id;
  const secondManager = await prisma.user.create({
    data: {
      email: `second-${suite}@shop.test`,
      name: "Tinashe Ncube",
      role: "MANAGER",
      companyId,
    },
    select: { id: true },
  });
  secondManagerId = secondManager.id;
});

afterAll(async () => {
  // Every relation cascades: one delete takes employees, profiles, rules,
  // tables, periods, runs and batches with it.
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
});

describe("the payroll track's writes", () => {
  it("writes an employee with the identity the returns need (SU-Gaps #3)", async () => {
    // "Name, phone, next of kin, village and photo are all required."
    expect(
      writeEmployee(companyId, {
        name: "Farai Dube",
        phone: "0771000001",
        position: "CASHIER",
        nextOfKinName: "Grace Dube",
        nextOfKinPhone: "0771000002",
        villageOfOrigin: "Mutoko",
        // no photo
      }),
    ).rejects.toBeInstanceOf(SetupStepRefusal);

    const farai = await writeEmployee(companyId, {
      name: "Farai Dube",
      phone: "0771000001",
      position: "CASHIER",
      nextOfKinName: "Grace Dube",
      nextOfKinPhone: "0771000002",
      villageOfOrigin: "Mutoko",
      photoUrl: "data:image/png;base64,ZmFrZQ==",
      dateOfBirth: "1990-05-01T00:00:00.000Z",
    });
    expect(farai.employeeId).toBe("EMP-0001");

    const chipo = await writeEmployee(companyId, {
      name: "Chipo Sibanda",
      phone: "0771000003",
      position: "SUPPORT_STAFF",
      nextOfKinName: "Baba Sibanda",
      nextOfKinPhone: "0771000004",
      villageOfOrigin: "Gweru",
      photoUrl: "data:image/png;base64,ZmFrZQ==",
    });
    expect(chipo.employeeId).toBe("EMP-0002");
    faraiId = farai.id;
    chipoId = chipo.id;

    // The identity write path persists — every field the P2 and the NSSA
    // schedule read, date of birth included (it turns the elderly credit on).
    const row = await prisma.employee.findUniqueOrThrow({ where: { id: faraiId } });
    expect(row.name).toBe("Farai Dube");
    expect(row.phone).toBe("0771000001");
    expect(row.nextOfKinName).toBe("Grace Dube");
    expect(row.nextOfKinPhone).toBe("0771000002");
    expect(row.villageOfOrigin).toBe("Mutoko");
    expect(row.passportPhotoUrl).toBe("data:image/png;base64,ZmFrZQ==");
    expect(row.position).toBe("CASHIER");
    expect(row.dateOfBirth?.toISOString()).toBe("1990-05-01T00:00:00.000Z");
  });

  it("sets the cycle, seeds the statutory tables and writes both numbers", async () => {
    await writeCycleAndTax(companyId, {
      cycle: "MONTHLY",
      paidIn: "USD",
      numbers: [
        { employeeId: faraiId, taxNumber: "BP1234567", nssaNumber: "NSSA-0001" },
        { employeeId: chipoId, taxNumber: "BP7654321", nssaNumber: "NSSA-0002" },
      ],
    });

    // A cycle is set.
    const company = await prisma.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { payrollCycle: true },
    });
    expect(company.payrollCycle).toBe("MONTHLY");

    // "Monthly and fortnightly only."
    expect(
      writeCycleAndTax(companyId, { cycle: "WEEKLY" as "MONTHLY", paidIn: "USD" }),
    ).rejects.toBeInstanceOf(SetupStepRefusal);

    // The statutory tables are on file: "From 1 Jan 2026 / Loaded".
    const tables = await prisma.payeTable.findMany({
      where: { companyId },
      include: { bands: { orderBy: { sortOrder: "asc" } } },
    });
    expect(new Set(tables.map((table) => table.currency))).toEqual(new Set(["USD", "ZWG"]));
    expect(tables.every((table) => table.isSeeded && table.bands.length === 6)).toBe(true);
    expect(tables.every((table) => table.effectiveFrom.getFullYear() === 2026)).toBe(true);

    const rates = await prisma.statutoryRate.findMany({ where: { companyId } });
    expect(rates.some((rate) => rate.key === "NSSA_POBS_EMPLOYEE" && rate.isSeeded)).toBe(true);
    expect(rates.some((rate) => rate.key === "AIDS_LEVY" && rate.isSeeded)).toBe(true);

    // Tax and NSSA numbers need a write path (SU-Gaps #3) — this is it.
    const farai = await prisma.employee.findUniqueOrThrow({ where: { id: faraiId } });
    expect(farai.taxNumber).toBe("BP1234567");
    expect(farai.nssaNumber).toBe("NSSA-0001");
    const chipo = await prisma.employee.findUniqueOrThrow({ where: { id: chipoId } });
    expect(chipo.taxNumber).toBe("BP7654321");
    expect(chipo.nssaNumber).toBe("NSSA-0002");
  });

  it("approves pay from a template, with the extras the engine reads", async () => {
    await writePayProfile(companyId, managerId, {
      template: { name: "Cashier", position: "CASHIER", baseAmount: 250 },
      assignment: {
        employeeId: faraiId,
        baseAmount: 250,
        extras: [{ label: "Transport", amount: 20 }],
      },
    });
    await writePayProfile(companyId, managerId, {
      template: { name: "Cleaner", position: "SUPPORT_STAFF", baseAmount: 180 },
      assignment: { employeeId: chipoId, baseAmount: 180 },
    });

    // One employee has approved pay — one active, APPROVED profile each.
    const profiles = await prisma.compensationProfile.findMany({
      where: { employeeId: { in: [faraiId, chipoId] } },
      orderBy: { createdAt: "asc" },
    });
    expect(profiles).toHaveLength(2);
    for (const profile of profiles) {
      expect(profile.status).toBe("ACTIVE");
      expect(profile.workflowStatus).toBe("APPROVED");
      expect(profile.approvedById).toBe(managerId);
    }
    expect(Number(profiles[0]!.baseAmount)).toBe(250);
    expect(Number(profiles[1]!.baseAmount)).toBe(180);

    // "Transport 20.00" is an employee-targeted allowance rule the engine reads.
    const transport = await prisma.compensationRule.findFirstOrThrow({
      where: { companyId, employeeId: faraiId, isActive: true },
    });
    expect(transport.name).toBe("Transport");
    expect(transport.type).toBe("ALLOWANCE");
    expect(Number(transport.value)).toBe(20);
    expect(transport.taxable).toBe(true);

    // The template exists for the position, and re-approving does not stack a
    // second Transport on top of the first.
    await writePayProfile(companyId, managerId, {
      template: { name: "Cashier", position: "CASHIER", baseAmount: 250 },
      assignment: { employeeId: faraiId, baseAmount: 250, extras: [{ label: "Transport", amount: 20 }] },
    });
    const extras = await prisma.compensationRule.findMany({
      where: { companyId, employeeId: faraiId, isActive: true, type: "ALLOWANCE" },
    });
    expect(extras).toHaveLength(1);
    const active = await prisma.compensationProfile.findMany({
      where: { employeeId: faraiId, status: "ACTIVE" },
    });
    expect(active).toHaveLength(1);
  });

  it("corrects one band and nothing else (SU-Gaps #4)", async () => {
    const band = await prisma.payeBand.findFirstOrThrow({
      where: { table: { companyId, currency: "USD" }, sortOrder: 1 },
    });
    expect(Number(band.ratePercent)).toBe(20); // 100.01–300, the 20% band

    await correctPayeBand(companyId, { bandId: band.id, rate: 22 });
    const corrected = await prisma.payeBand.findFirstOrThrow({
      where: { table: { companyId, currency: "USD" }, sortOrder: 1 },
    });
    expect(Number(corrected.ratePercent)).toBe(22);
    expect(Number(corrected.lowerBound)).toBe(100.01); // untouched
    expect(Number(corrected.deductAmount)).toBe(20); // untouched

    // No other band moved.
    const during = await prisma.payeBand.findMany({
      where: { table: { companyId, currency: "USD" } },
      orderBy: { sortOrder: "asc" },
    });
    expect(during.map((row) => Number(row.ratePercent))).toEqual([0, 22, 25, 30, 35, 40]);

    // Put it back, so the run below computes on the pack as published.
    await correctPayeBand(companyId, { bandId: band.id, rate: 20 });
    const after = await prisma.payeBand.findMany({
      where: { table: { companyId, currency: "USD" } },
      orderBy: { sortOrder: "asc" },
    });
    expect(after.map((row) => Number(row.ratePercent))).toEqual([0, 20, 25, 30, 35, 40]);

    // Another workspace's band is not this workspace's to correct.
    const foreign = await prisma.company.create({
      data: { name: `Foreign ${suite}`, slug: `foreign-${suite}` },
      select: { id: true },
    });
    const foreignTable = await prisma.payeTable.create({
      data: {
        companyId: foreign.id,
        currency: "USD",
        label: "Foreign",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
        bands: { create: [{ lowerBound: 0, upperBound: null, ratePercent: 0 }] },
      },
      select: { bands: { select: { id: true } } },
    });
    await expect(
      correctPayeBand(companyId, { bandId: foreignTable.bands[0]!.id, rate: 10 }),
    ).rejects.toBeInstanceOf(SetupStepRefusal);
    await prisma.company.delete({ where: { id: foreign.id } });
  });

  it("creates and approves the first run with hand-worked figures", async () => {
    const run = await createAndApproveRun(companyId, { actingUserId: managerId });

    expect(run.status).toBe("APPROVED");
    expect(run.people).toBe(2);
    // The period is the current month, on the monthly cycle.
    expect(run.periodId).toBeTruthy();
    expect(run.label).toBe(
      new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
        new Date(),
      ),
    );

    const persisted = await prisma.payrollRun.findUniqueOrThrow({
      where: { id: run.runId },
      select: { status: true, approvedById: true, netTotal: true, grossTotal: true },
    });
    expect(persisted.status).toBe("APPROVED");
    expect(persisted.approvedById).toBe(managerId);

    const lines = await prisma.payrollLineItem.findMany({
      where: { runId: run.runId },
      include: { components: true, employee: { select: { name: true } } },
      orderBy: { employee: { name: "asc" } },
    });
    expect(lines.map((line) => line.employee.name)).toEqual(["Chipo Sibanda", "Farai Dube"]);

    /* Chipo: base 180, no extras.
     *   gross        180.00
     *   NSSA          4.5% of min(180, 700)          =   8.10
     *   PAYE         20% of (180 − 8.10) − 20        =  14.38
     *   AIDS levy     3% of 14.38                    =   0.43
     *   net          180 − 8.10 − 14.38 − 0.43       = 157.09 */
    const chipo = lines[0]!;
    expect(Number(chipo.grossAmount)).toBe(180);
    expect(Number(chipo.netAmount)).toBe(157.09);
    expect(
      Number(chipo.components.find((c) => c.statutoryKey === "PAYE")?.amount ?? 0),
    ).toBe(14.38);
    expect(
      Number(chipo.components.find((c) => c.statutoryKey === "NSSA_POBS_EMPLOYEE")?.amount ?? 0),
    ).toBe(8.10);
    expect(
      Number(chipo.components.find((c) => c.statutoryKey === "AIDS_LEVY")?.amount ?? 0),
    ).toBe(0.43);

    /* Farai: base 250 + Transport 20, both taxable.
     *   gross        270.00
     *   NSSA          4.5% of min(270, 700)          =  12.15
     *   PAYE         20% of (270 − 12.15) − 20        =  31.57
     *   AIDS levy     3% of 31.57                    =   0.95
     *   net          270 − 12.15 − 31.57 − 0.95      = 225.33 */
    const farai = lines[1]!;
    expect(Number(farai.grossAmount)).toBe(270);
    expect(Number(farai.netAmount)).toBe(225.33);
    expect(
      Number(farai.components.find((c) => c.statutoryKey === "PAYE")?.amount ?? 0),
    ).toBe(31.57);
    expect(
      Number(farai.components.find((c) => c.statutoryKey === "NSSA_POBS_EMPLOYEE")?.amount ?? 0),
    ).toBe(12.15);
    expect(
      Number(farai.components.find((c) => c.statutoryKey === "AIDS_LEVY")?.amount ?? 0),
    ).toBe(0.95);

    // The run's own totals agree with the lines.
    expect(Number(persisted.grossTotal)).toBe(450);
    expect(Number(persisted.netTotal)).toBe(382.42);

    // SU-Gaps #11: the run opened the accounting period it falls in.
    const periodStart = await prisma.payrollPeriod.findUniqueOrThrow({
      where: { id: run.periodId },
      select: { startDate: true },
    });
    const accounting = await prisma.accountingPeriod.findFirst({
      where: {
        companyId,
        startDate: { lte: periodStart.startDate },
        endDate: { gte: periodStart.startDate },
      },
    });
    expect(accounting?.status).toBe("OPEN");
  });

  it("refuses to let one person pay alone (SU-Gaps #6)", async () => {
    const run = await prisma.payrollRun.findFirstOrThrow({
      where: { companyId, status: "APPROVED" },
      orderBy: { approvedAt: "desc" },
      select: { id: true },
    });

    // The custodian is the run's approver: the board's own refusal.
    const alone = await payOutCash(companyId, { runId: run.id, cashCustodianId: managerId });
    expect(alone).toEqual({ refused: true, reason: "Needs a second person" });
    expect(await prisma.disbursementBatch.count({ where: { companyId } })).toBe(0);
  });

  it("pays out in cash under a second person's custody", async () => {
    const run = await prisma.payrollRun.findFirstOrThrow({
      where: { companyId, status: "APPROVED" },
      orderBy: { approvedAt: "desc" },
      select: { id: true },
    });

    const result = await payOutCash(companyId, {
      runId: run.id,
      cashCustodianId: secondManagerId,
    });
    expect(result.refused).toBe(false);
    if (result.refused) return;

    expect(result.totalAmount).toBe(382.42);
    expect(result.currency).toBe("USD");
    expect(result.itemCount).toBe(2);

    const batch = await prisma.disbursementBatch.findUniqueOrThrow({
      where: { id: result.batchId },
      include: { items: true },
    });
    expect(batch.status).toBe("PAID");
    expect(batch.method).toBe("CASH");
    expect(batch.approvedById).toBe(secondManagerId); // the second person approves
    expect(batch.paidAt).not.toBeNull();
    expect(Number(batch.totalAmount)).toBe(382.42);
    expect(batch.items).toHaveLength(2);
    expect(batch.items.every((item) => item.status === "PAID" && item.paidAt !== null)).toBe(true);

    // Paying twice is a refusal, not a second batch.
    const again = await payOutCash(companyId, { runId: run.id, cashCustodianId: secondManagerId });
    expect(again.refused).toBe(true);
    expect(await prisma.disbursementBatch.count({ where: { companyId } })).toBe(1);
  });

  it("opens a period idempotently and never touches a closed one (SU-Gaps #11)", async () => {
    // The run already opened December 2026: the same period comes back.
    const first = await openPeriod(companyId, { year: 2026, month: 12 });
    const second = await openPeriod(companyId, { year: 2026, month: 12 });
    expect(first.opened).toBe(false); // already open, not created
    expect(second.periodId).toBe(first.periodId);

    const count = await prisma.accountingPeriod.count({
      where: {
        companyId,
        startDate: { lte: new Date(Date.UTC(2026, 11, 31, 23, 59, 59, 999)) },
        endDate: { gte: new Date(Date.UTC(2026, 11, 1)) },
      },
    });
    expect(count).toBe(1);

    // A closed period is the books' answer: nothing is opened over it, and it
    // is not touched.
    const closed = await prisma.accountingPeriod.create({
      data: {
        companyId,
        startDate: new Date(Date.UTC(2027, 0, 1)),
        endDate: new Date(Date.UTC(2027, 0, 31, 23, 59, 59, 999)),
        status: "CLOSED",
        closedAt: new Date("2027-02-02T00:00:00.000Z"),
      },
      select: { id: true, closedAt: true },
    });
    const overClosed = await openPeriod(companyId, { year: 2027, month: 1 });
    expect(overClosed).toEqual({ periodId: closed.id, status: "CLOSED", opened: false });

    const untouched = await prisma.accountingPeriod.findUniqueOrThrow({ where: { id: closed.id } });
    expect(untouched.status).toBe("CLOSED");
    expect(untouched.closedAt?.toISOString()).toBe("2027-02-02T00:00:00.000Z");

    // And no OPEN period was quietly created alongside it.
    expect(
      await prisma.accountingPeriod.count({
        where: {
          companyId,
          startDate: { lte: new Date(Date.UTC(2027, 0, 31, 23, 59, 59, 999)) },
          endDate: { gte: new Date(Date.UTC(2027, 0, 1)) },
        },
      }),
    ).toBe(1);
  });

  it("reads the done summary off the records (rule 05)", async () => {
    const summary = await payrollDoneSummary(companyId);
    expect(summary.employees).toBe(2);
    expect(summary.approved).toBe(2);
    expect(summary.cycle).toBe("Monthly");
    expect(summary.numbersMissing).toBe(0);
    expect(summary.runLabel).toBe(
      new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
        new Date(),
      ),
    );
    expect(summary.paidTotal).toBe(382.42);
    expect(summary.paidMethod).toBe("cash");
    expect(summary.payslipsReady).toBe(2);
  });
});