/**
 * Guided setup — the school and gold tracks' writes (SU-Schools-1/2/3/4,
 * SU-Gold-1/2/3/4).
 *
 * One server-side function per step, each taking `(companyId, payload)` and
 * writing only its own step's records. The read model (`lib/setup/tracks.ts`)
 * ticks each step from what these leave behind: an open term, a fee structure,
 * a pupil with a parent, a receipt allocated to an issued invoice; a site, two
 * witnesses, a price, a pour.
 *
 * **Reuse, not reimplementation (SU-Gaps: "School provisioning — Year, terms
 * and classes are seeded by a script; call it")**: `writeSchoolYear` runs
 * `provisionSchool` (`lib/schools/provision.ts`, the function behind
 * `scripts/provision-school.ts`) first — it grants the schools bundle, seeds
 * the chart of accounts and the `SCHOOL_FEE_*` posting rules the first receipt
 * needs (the step's own blocked-when), and lays the class ladder down — then
 * applies the owner's own year and term dates on top. `importStudents` reuses
 * `ensureCurrentTermEnrolments`; `recordFirstPour` reuses
 * `snapshotGoldUsdValue`, exactly as `/api/gold/pours` does.
 *
 * The school fee documents follow the same shapes as the v2 fee routes: an
 * invoice ISSUED from the term's structure (`app/api/v2/schools/fees/invoices`)
 * and a receipt POSTED the moment the money is taken
 * (`.../fees/receipts/route.ts`), the allocation carried rather than dropped.
 */

import { Prisma } from "@prisma/client";
import type { EmployeePosition, SchoolFeePaymentMethod } from "@prisma/client";

import { snapshotGoldUsdValue } from "@/lib/gold/valuation";
import { reserveIdentifier } from "@/lib/id-generator";
import { money, minMoney, sumMoney } from "@/lib/money";
import { prisma } from "@/lib/prisma";
import { activateTerm } from "@/lib/schools/calendar";
import { CLASS_LADDER } from "@/lib/schools/class-stage";
import { ensureCurrentTermEnrolments, provisionSchool } from "@/lib/schools/provision";

/**
 * A refusal the API translates, not a crash — the same shape as the payroll
 * track's (`lib/setup/payroll-steps.ts`): `status` is the HTTP status the
 * route answers with.
 */
export class SetupStepRefusal extends Error {
  constructor(message: string, readonly status: number = 409) {
    super(message);
    this.name = "SetupStepRefusal";
  }
}

/* ---------------------------------------------------------------------- *
 * School — shared reads
 * ---------------------------------------------------------------------- */

/** The school's open term, or null when none is (SU-Schools-1: "Term 3 Open"). */
async function currentTerm(companyId: string) {
  return prisma.schoolTerm.findFirst({
    where: { companyId, isActive: true },
    orderBy: { startDate: "desc" },
    select: {
      id: true,
      code: true,
      name: true,
      startDate: true,
      endDate: true,
      academicYearId: true,
    },
  });
}

/** `Grade 3` → the ladder's own row (`G3`, level 3); a name off the ladder → null. */
function ladderRung(name: string) {
  const wanted = name.trim().toLowerCase();
  return CLASS_LADDER.find((rung) => rung.name.toLowerCase() === wanted) ?? null;
}

/** A class code no class of the school has: the ladder's, then the slug, then -2, -3… */
async function freeClassCode(companyId: string, name: string) {
  const rung = ladderRung(name);
  const base =
    rung?.code ??
    (name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toUpperCase() ||
      "CLASS");
  for (let n = 1; ; n += 1) {
    const code = n === 1 ? base : `${base}-${n}`;
    const taken = await prisma.schoolClass.findFirst({
      where: { companyId, code },
      select: { id: true },
    });
    if (!taken) return code;
  }
}

/* ---------------------------------------------------------------------- *
 * School 1 · School (SU-Schools-1): the year, the grading, the terms.
 * ---------------------------------------------------------------------- */

export type SchoolTermWrite = {
  code: string;
  name: string;
  /** ISO or any date the browser posts. */
  starts: string;
  ends: string;
};

/**
 * The school year (SU-Schools-1): the school's name, the academic year, the
 * grading it marks out of, and the terms with their own dates — the board's
 * Term 1 Over, Term 2 Over, Term 3 Open.
 *
 * `provisionSchool` runs first (see the module head): the bundle, the chart and
 * the posting rules, the ladder, the subject catalogue. What it cannot know is
 * the owner's own term dates, so the payload's terms are upserted onto the year
 * by code, and the term the owner is *in* — the one containing today, else
 * the last — is the one activated (`activateTerm`, the calendar's own single
 * active term per year).
 *
 * "Marks out of 100" is a default grading scheme (`SchoolGradingScheme`): a
 * plain five-band table covering 0..gradingMax, a default a school edits
 * rather than unpicks — the same philosophy `provisionSchool` seeds with.
 */
export async function writeSchoolYear(
  companyId: string,
  payload: {
    schoolName?: string | null;
    academicYear: number;
    gradingMax?: number | null;
    terms: SchoolTermWrite[];
  },
): Promise<{
  yearId: string;
  yearCode: string;
  terms: Array<{ id: string; code: string; isActive: boolean }>;
  gradedOut: number;
  provisioned: boolean;
}> {
  const year = Math.trunc(Number(payload.academicYear));
  if (!Number.isFinite(year) || year < 2000 || year > 2100) {
    throw new SetupStepRefusal("An academic year is a year, like 2026", 400);
  }
  const terms = payload.terms
    .map((term) => ({
      code: term.code?.trim() ?? "",
      name: term.name?.trim() ?? "",
      starts: new Date(term.starts),
      ends: new Date(term.ends),
    }))
    .filter((term) => term.code !== "");
  if (terms.length === 0) {
    throw new SetupStepRefusal("A school year needs at least one term", 400);
  }
  for (const term of terms) {
    if (Number.isNaN(term.starts.getTime()) || Number.isNaN(term.ends.getTime())) {
      throw new SetupStepRefusal(`Term ${term.code} has no dates a calendar knows`, 400);
    }
    if (term.starts > term.ends) {
      throw new SetupStepRefusal(`Term ${term.code} ends before it starts`, 400);
    }
  }

  const gradingMax = payload.gradingMax == null ? 100 : Math.trunc(Number(payload.gradingMax));
  if (!Number.isFinite(gradingMax) || gradingMax <= 0 || gradingMax > 100) {
    // `lib/schools/grading.ts` holds bands to 0-100; a scheme marking out of
    // more than that is a table the school has to write itself.
    throw new SetupStepRefusal("Marks are out of 100 or less", 400);
  }

  // The script first (SU-Gaps): year, template terms, the ladder, the bundle,
  // the chart and the SCHOOL_FEE_* posting rules — all the defaults a school
  // edits. Idempotent, so a re-run adds only what is missing.
  await provisionSchool({ companyId, year });

  const schoolName = payload.schoolName?.trim();
  if (schoolName) {
    await prisma.company.update({ where: { id: companyId }, data: { name: schoolName } });
  }

  const yearCode = String(year);
  const yearRow =
    (await prisma.schoolAcademicYear.findFirst({
      where: { companyId, code: yearCode },
      select: { id: true, code: true },
    })) ??
    (await prisma.schoolAcademicYear.create({
      data: {
        companyId,
        code: yearCode,
        name: `${year} Academic Year`,
        startDate: new Date(Date.UTC(year, 0, 1)),
        endDate: new Date(Date.UTC(year, 11, 31)),
      },
      select: { id: true, code: true },
    }));

  const termRows = [] as Array<{ id: string; code: string; startDate: Date; endDate: Date }>;
  for (const term of terms) {
    const row = await prisma.schoolTerm.upsert({
      where: {
        companyId_academicYearId_code: { companyId, academicYearId: yearRow.id, code: term.code },
      },
      update: { name: term.name || term.code, startDate: term.starts, endDate: term.ends },
      create: {
        companyId,
        academicYearId: yearRow.id,
        code: term.code,
        name: term.name || term.code,
        startDate: term.starts,
        endDate: term.ends,
      },
      select: { id: true, code: true, startDate: true, endDate: true },
    });
    termRows.push(row);
  }

  // The term the owner is in — the one containing today, else the last — is
  // the open one. `activateTerm` keeps a single active term per school.
  const now = new Date();
  const open =
    termRows.find((term) => term.startDate <= now && now <= term.endDate) ??
    termRows[termRows.length - 1]!;
  await activateTerm({ companyId, termId: open.id });

  // "Marks out of 100" — a default scheme only when the school has none.
  const hasScheme = await prisma.schoolGradingScheme.findFirst({
    where: { companyId },
    select: { id: true },
  });
  if (!hasScheme) {
    await prisma.schoolGradingScheme.create({
      data: {
        companyId,
        code: "DEFAULT",
        name: "Marks out of 100",
        isDefault: true,
        bands: {
          create: [
            // A plain five-band table covering every mark exactly once.
            { companyId, grade: "E", minScore: 0, maxScore: 39.99 },
            { companyId, grade: "D", minScore: 40, maxScore: 49.99 },
            { companyId, grade: "C", minScore: 50, maxScore: 64.99 },
            { companyId, grade: "B", minScore: 65, maxScore: 74.99 },
            { companyId, grade: "A", minScore: 75, maxScore: gradingMax },
          ],
        },
      },
      select: { id: true },
    });
  }

  return {
    yearId: yearRow.id,
    yearCode: yearRow.code,
    terms: termRows.map((term) => ({
      id: term.id,
      code: term.code,
      isActive: term.id === open.id,
    })),
    gradedOut: gradingMax,
    provisioned: true,
  };
}

/* ---------------------------------------------------------------------- *
 * School 2 · Classes and fees (SU-Schools-2): Class, Capacity, Fee per term.
 * ---------------------------------------------------------------------- */

/**
 * The classes and their fees (SU-Schools-2): one `SchoolClass` per row —
 * the ladder's own row when the name is one of its rungs (`Grade 3` keeps the
 * code and level `provisionSchool` laid down) — and the class's fee structure
 * on every term of the year, so any term can be billed against.
 *
 * The structure is upserted by the schema's own key
 * `(companyId, termId, classId, name)` and carries one `TUITION` line at the
 * per-term fee, ACTIVE, in the currency the board draws (US$). Idempotent:
 * saving the same rows twice updates the fee, it does not stack a second
 * structure.
 */
export async function writeClassFees(
  companyId: string,
  payload: {
    classes: Array<{
      name: string;
      capacity?: number | null;
      feePerTerm: number | string;
      currency?: string | null;
    }>;
  },
): Promise<{ classes: number; feeStructures: number }> {
  const term = await currentTerm(companyId);
  if (!term) {
    // The step's own blocked-when (SU-Map): "No active term".
    throw new SetupStepRefusal("No active term — open the school year first", 409);
  }
  const rows = payload.classes
    .map((row) => ({
      name: row.name?.trim() ?? "",
      capacity: row.capacity == null || `${row.capacity}` === "" ? null : Math.trunc(Number(row.capacity)),
      feePerTerm: money(row.feePerTerm ?? 0),
      currency: (row.currency?.trim() || "USD").toUpperCase(),
    }))
    .filter((row) => row.name !== "");
  if (rows.length === 0) {
    throw new SetupStepRefusal("Name at least one class", 400);
  }

  // Every term of the year the class is billed across — usually three.
  const yearTerms = await prisma.schoolTerm.findMany({
    where: { companyId, academicYear: { isActive: true } },
    orderBy: { startDate: "asc" },
    select: { id: true },
  });
  const termIds = yearTerms.length > 0 ? yearTerms.map((t) => t.id) : [term.id];

  let classes = 0;
  let feeStructures = 0;
  for (const row of rows) {
    const existing = await prisma.schoolClass.findFirst({
      where: { companyId, name: { equals: row.name, mode: "insensitive" } },
      select: { id: true },
    });
    const schoolClass =
      existing ??
      (await prisma.schoolClass.create({
        data: {
          companyId,
          code: await freeClassCode(companyId, row.name),
          name: row.name,
          level: ladderRung(row.name)?.level ?? null,
          academicYearId: term.academicYearId ?? null,
        },
        select: { id: true },
      }));
    if (existing && row.capacity != null) {
      await prisma.schoolClass.update({
        where: { id: existing.id },
        data: { capacity: row.capacity },
      });
    } else if (!existing && row.capacity != null) {
      await prisma.schoolClass.update({
        where: { id: schoolClass.id },
        data: { capacity: row.capacity },
      });
    }
    classes += 1;

    for (const termId of termIds) {
      const structure = await prisma.schoolFeeStructure.upsert({
        where: {
          companyId_termId_classId_name: {
            companyId,
            termId,
            classId: schoolClass.id,
            name: "School fees",
          },
        },
        update: { status: "ACTIVE", currency: row.currency },
        create: {
          companyId,
          termId,
          classId: schoolClass.id,
          name: "School fees",
          currency: row.currency,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      await prisma.schoolFeeStructureLine.upsert({
        where: {
          companyId_feeStructureId_feeCode: {
            companyId,
            feeStructureId: structure.id,
            feeCode: "TUITION",
          },
        },
        update: { amount: row.feePerTerm },
        create: {
          companyId,
          feeStructureId: structure.id,
          feeCode: "TUITION",
          description: "Tuition",
          amount: row.feePerTerm,
        },
        select: { id: true },
      });
      feeStructures += 1;
    }
  }

  return { classes, feeStructures };
}

/* ---------------------------------------------------------------------- *
 * School 3 · Students and parents (SU-Schools-3): the import.
 * ---------------------------------------------------------------------- */

/** `STU-0001`, `STU-0002`… — one sequence per school. */
async function nextStudentNo(tx: Prisma.TransactionClient, companyId: string) {
  let max = 0;
  const taken = new Set<string>();
  const rows = await tx.schoolStudent.findMany({
    where: { companyId },
    select: { studentNo: true },
  });
  for (const row of rows) {
    taken.add(row.studentNo);
    const match = row.studentNo.match(/^STU-(\d+)$/i);
    if (match) max = Math.max(max, Number(match[1]));
  }
  let next = max + 1;
  let candidate = `STU-${String(next).padStart(4, "0")}`;
  while (taken.has(candidate)) {
    next += 1;
    candidate = `STU-${String(next).padStart(4, "0")}`;
  }
  return candidate;
}

/** `GRD-0001`, `GRD-0002`… — one sequence per school. */
async function nextGuardianNo(tx: Prisma.TransactionClient, companyId: string) {
  let max = 0;
  const taken = new Set<string>();
  const rows = await tx.schoolGuardian.findMany({
    where: { companyId },
    select: { guardianNo: true },
  });
  for (const row of rows) {
    taken.add(row.guardianNo);
    const match = row.guardianNo.match(/^GRD-(\d+)$/i);
    if (match) max = Math.max(max, Number(match[1]));
  }
  let next = max + 1;
  let candidate = `GRD-${String(next).padStart(4, "0")}`;
  while (taken.has(candidate)) {
    next += 1;
    candidate = `GRD-${String(next).padStart(4, "0")}`;
  }
  return candidate;
}

/** "Anesu Chikwanha" → first "Anesu", last "Chikwanha"; one word → both of it. */
function splitName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] ?? name.trim();
  const lastName = parts.slice(1).join(" ") || firstName;
  return { firstName, lastName };
}

/**
 * Import the students and their parents (SU-Schools-3): one `SchoolStudent`
 * per row — ACTIVE, in the class the row names — and, where the row carries
 * one, a `SchoolGuardian` linked as the primary parent.
 *
 * Rule 02 as the board draws it: the counts save as they go
 * ("412 students · 380 parents"). A row already on the roll (the same child
 * in the same class) keeps its place — an import run twice does not double the
 * roll. And a class on a pupil's record is still not an enrolment, so the
 * provision script's own `ensureCurrentTermEnrolments` runs at the end.
 */
export async function importStudents(
  companyId: string,
  payload: {
    rows: Array<{
      name?: string | null;
      className?: string | null;
      guardianName?: string | null;
      guardianPhone?: string | null;
    }>;
  },
): Promise<{ created: number; parents: number }> {
  const term = await currentTerm(companyId);
  if (!term) {
    throw new SetupStepRefusal("No active term — open the school year first", 409);
  }

  const rows = payload.rows.filter((row) => typeof row?.name === "string" && row.name.trim() !== "");
  if (rows.length === 0) {
    throw new SetupStepRefusal("The import carried no names", 400);
  }

  const classes = await prisma.schoolClass.findMany({
    where: { companyId },
    select: { id: true, name: true },
  });
  const classByName = new Map(classes.map((row) => [row.name.trim().toLowerCase(), row.id]));

  let created = 0;
  let parents = 0;

  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      const name = (row.name ?? "").trim();
      const { firstName, lastName } = splitName(name);
      const className = (row.className ?? "").trim().toLowerCase();
      const classId = className ? (classByName.get(className) ?? null) : null;

      // The same child in the same class keeps their row on a re-import.
      const existing = await tx.schoolStudent.findFirst({
        where: {
          companyId,
          firstName: { equals: firstName, mode: "insensitive" },
          lastName: { equals: lastName, mode: "insensitive" },
          currentClassId: classId,
        },
        select: { id: true },
      });
      if (existing) continue;

      const student = await tx.schoolStudent.create({
        data: {
          companyId,
          studentNo: await nextStudentNo(tx, companyId),
          firstName,
          lastName,
          status: "ACTIVE",
          currentClassId: classId,
        },
        select: { id: true },
      });
      created += 1;

      const guardianName = (row.guardianName ?? "").trim();
      const guardianPhone = (row.guardianPhone ?? "").trim();
      if (guardianName || guardianPhone) {
        const guardian = await tx.schoolGuardian.create({
          data: {
            companyId,
            guardianNo: await nextGuardianNo(tx, companyId),
            ...splitName(guardianName || guardianPhone),
            phone: guardianPhone,
          },
          select: { id: true },
        });
        parents += 1;
        await tx.schoolStudentGuardian.create({
          data: {
            companyId,
            studentId: student.id,
            guardianId: guardian.id,
            relationship: "Parent",
            isPrimary: true,
          },
        });
      }
    }
  });

  // A class on a pupil's record is not an enrolment — the provision script's
  // own closing move, reused verbatim so the register and the fee runs agree.
  await ensureCurrentTermEnrolments({ companyId, termId: term.id });

  return { created, parents };
}

/* ---------------------------------------------------------------------- *
 * School 4 · First receipt (SU-Schools-4): Take the first fee.
 * ---------------------------------------------------------------------- */

/** "Cash / Bank / Card / EcoCash" — the board's four, on the schema's enum. */
const PAYMENT_METHODS: Record<string, SchoolFeePaymentMethod> = {
  CASH: "CASH",
  BANK: "BANK_TRANSFER",
  CARD: "CARD",
  ECOCASH: "MOBILE_MONEY",
};

/**
 * Take the first fee (SU-Schools-4): issue the child's invoice for the current
 * term's structure — the board's "Term 3 fees · Issued to 405" — and allocate
 * the receipt to it on the spot.
 *
 * The shapes are the v2 fee routes' own: the invoice ISSUED with a line per
 * structure line, the receipt POSTED the moment the money is taken, the
 * allocation carried rather than dropped (a parent who hands over more than
 * the bill leaves the difference on the family's account,
 * `amountUnallocated`). The invoice keeps its ISSUED status against the
 * allocation — the read model ticks this step from an allocation on an
 * *issued* invoice (`lib/setup/tracks.ts`), and the bursar's own screens
 * recalculate PART_PAID/PAID from the balances anyway.
 */
export async function receiptFirstFee(
  companyId: string,
  payload: {
    studentId: string;
    amount: number | string;
    /** The board's own word: CASH, BANK, CARD or ECOCASH. */
    paidBy: string;
    actingUserId?: string | null;
  },
): Promise<{
  invoiceId: string;
  invoiceNo: string;
  receiptId: string;
  receiptNo: string;
  allocated: number;
  unallocated: number;
}> {
  const paidBy = (payload.paidBy ?? "").trim().toUpperCase();
  const paymentMethod = PAYMENT_METHODS[paidBy];
  if (!paymentMethod) {
    throw new SetupStepRefusal("Paid by cash, bank, card or EcoCash", 400);
  }

  const amount = money(payload.amount ?? 0);
  if (amount.lessThanOrEqualTo(0)) {
    throw new SetupStepRefusal("The fee has to be more than zero", 400);
  }

  const term = await currentTerm(companyId);
  if (!term) {
    throw new SetupStepRefusal("No active term — open the school year first", 409);
  }

  const student = await prisma.schoolStudent.findFirst({
    where: { id: payload.studentId, companyId },
    select: { id: true, currentClassId: true },
  });
  if (!student) {
    throw new SetupStepRefusal("Not a student of this school", 404);
  }

  // The current term's structure for the child's class — the one the Classes
  // step wrote; the term's first structure as the fallback for a child whose
  // class has none of its own.
  const structure =
    (student.currentClassId
      ? await prisma.schoolFeeStructure.findFirst({
          where: { companyId, termId: term.id, classId: student.currentClassId },
          orderBy: [{ status: "asc" }, { createdAt: "asc" }],
          include: { lines: { orderBy: { sortOrder: "asc" } } },
        })
      : null) ??
    (await prisma.schoolFeeStructure.findFirst({
      where: { companyId, termId: term.id },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      include: { lines: { orderBy: { sortOrder: "asc" } } },
    }));
  if (!structure || structure.lines.length === 0) {
    throw new SetupStepRefusal("No fee structure for this term — set the class fees first", 409);
  }

  const invoiceNo = await reserveIdentifier(prisma, { companyId, entity: "SCHOOL_FEE_INVOICE" });
  const receiptNo = await reserveIdentifier(prisma, { companyId, entity: "SCHOOL_FEE_RECEIPT" });
  const now = new Date();

  const out = await prisma.$transaction(async (tx) => {
    // The invoice: ISSUED, a line per structure line, totals straight off them.
    const invoice = await tx.schoolFeeInvoice.create({
      data: {
        companyId,
        invoiceNo,
        studentId: student.id,
        termId: term.id,
        feeStructureId: structure.id,
        issueDate: now,
        dueDate: term.endDate,
        status: "ISSUED",
        currency: structure.currency,
        exchangeRate: new Prisma.Decimal(1),
        issuedById: payload.actingUserId ?? null,
        issuedAt: now,
        createdById: payload.actingUserId ?? null,
        lines: {
          create: structure.lines.map((line) => ({
            companyId,
            feeCode: line.feeCode,
            description: line.description,
            quantity: new Prisma.Decimal(1),
            unitAmount: line.amount,
            taxRate: new Prisma.Decimal(0),
            taxAmount: new Prisma.Decimal(0),
            lineTotal: line.amount,
          })),
        },
      },
      select: { id: true, invoiceNo: true },
    });
    const total = sumMoney(structure.lines.map((line) => line.amount));

    // The receipt: POSTED the moment the money is taken, the allocation
    // carried, the surplus kept as the family's credit (not dropped).
    const allocated = minMoney(amount, total);
    const unallocated = amount.minus(allocated);
    const receipt = await tx.schoolFeeReceipt.create({
      data: {
        companyId,
        receiptNo,
        studentId: student.id,
        receiptDate: now,
        paymentMethod,
        amountReceived: amount,
        amountAllocated: allocated,
        amountUnallocated: unallocated,
        currency: structure.currency,
        exchangeRate: new Prisma.Decimal(1),
        baseAmount: amount,
        status: "POSTED",
        notes: "First fee received (guided setup).",
        createdById: payload.actingUserId ?? null,
        postedById: payload.actingUserId ?? null,
        postedAt: now,
        allocations: {
          create: {
            companyId,
            invoiceId: invoice.id,
            allocatedAmount: allocated,
          },
        },
      },
      select: { id: true, receiptNo: true },
    });

    // The invoice's own balances, so the bursar's screens read the paid and
    // outstanding figures off the row itself — the status stays ISSUED (see
    // the function head).
    await tx.schoolFeeInvoice.update({
      where: { id: invoice.id },
      data: {
        subTotal: total,
        taxTotal: new Prisma.Decimal(0),
        totalAmount: total,
        baseAmount: total,
        paidAmount: allocated,
        balanceAmount: total.minus(allocated),
        creditAmount: allocated.minus(total).greaterThan(0) ? allocated.minus(total) : new Prisma.Decimal(0),
      },
    });

    return { invoice, receipt, allocated, unallocated };
  });

  return {
    invoiceId: out.invoice.id,
    invoiceNo: out.invoice.invoiceNo,
    receiptId: out.receipt.id,
    receiptNo: out.receipt.receiptNo,
    allocated: Number(out.allocated),
    unallocated: Number(out.unallocated),
  };
}

/* ---------------------------------------------------------------------- *
 * Gold 1 · Site and store (SU-Gold-1): where the gold is poured and kept.
 * ---------------------------------------------------------------------- */

/**
 * The mine's site and its store (SU-Gold-1): a `Site` — where the pours are
 * recorded — and, where the owner said where the gold is kept, the gold
 * config's `defaultStorageLocation`, the same default the pour screens offer
 * ("Vault A").
 */
export async function writeGoldSite(
  companyId: string,
  payload: { name?: string | null; location?: string | null; store?: string | null },
): Promise<{ siteId: string; name: string; store: string | null }> {
  const name = payload.name?.trim() ?? "";
  if (!name) {
    throw new SetupStepRefusal("A site needs a name", 400);
  }
  const location = payload.location?.trim() || null;
  const store = payload.store?.trim() || null;

  const site =
    (await prisma.site.findFirst({
      where: { companyId, name: { equals: name, mode: "insensitive" } },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    })) ??
    (await prisma.site.create({
      data: {
        companyId,
        name,
        code: await (async () => {
          const base =
            name
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-+|-+$/g, "")
              .toUpperCase() || "SITE";
          for (let n = 1; ; n += 1) {
            const code = n === 1 ? base : `${base}-${n}`;
            const taken = await prisma.site.findFirst({
              where: { companyId, code },
              select: { id: true },
            });
            if (!taken) return code;
          }
        })(),
        location,
      },
      select: { id: true, name: true },
    }));
  if (location !== null || !site) {
    await prisma.site.update({ where: { id: site.id }, data: { location } });
  }

  // "Where the gold is kept" — the config's own default, the pour screens read.
  await prisma.goldCompanyConfig.upsert({
    where: { companyId },
    update: store ? { defaultStorageLocation: store } : {},
    create: { companyId, ...(store ? { defaultStorageLocation: store } : {}) },
  });

  return { siteId: site.id, name: site.name, store };
}

/* ---------------------------------------------------------------------- *
 * Gold 2 · Witnesses (SU-Gold-2): who witnesses a pour.
 * ---------------------------------------------------------------------- */

/** `EMP-0001`, `EMP-0002`… — the same sequence the HR route generates. */
async function nextEmployeeId(companyId: string) {
  let max = 0;
  const taken = new Set<string>();
  const rows = await prisma.employee.findMany({
    where: { companyId },
    select: { employeeId: true },
  });
  for (const row of rows) {
    taken.add(row.employeeId);
    const match = row.employeeId.match(/^EMP-(\d+)$/i);
    if (match) max = Math.max(max, Number(match[1]));
  }
  let next = max + 1;
  let candidate = `EMP-${String(next).padStart(4, "0")}`;
  while (taken.has(candidate)) {
    next += 1;
    candidate = `EMP-${String(next).padStart(4, "0")}`;
  }
  return candidate;
}

/**
 * The words the owner typed, on the closest rung of the ladder the enum
 * carries — "Shift boss" is a supervisor, a mine hand is an operator.
 */
function witnessPosition(typed: string | null | undefined): { position: EmployeePosition; jobTitle: string | null } {
  const words = typed?.trim() ?? "";
  if (!words) return { position: "OPERATOR", jobTitle: null };
  const lower = words.toLowerCase();
  if (lower.includes("manager")) return { position: "MANAGER", jobTitle: words };
  if (/(shift boss|supervisor|foreman)/.test(lower)) return { position: "SUPERVISOR", jobTitle: words };
  if (lower.includes("account")) return { position: "ACCOUNTANT", jobTitle: words };
  return { position: "OPERATOR", jobTitle: words };
}

/**
 * The pour's witnesses (SU-Gold-2): an `Employee` each — `GoldPour`'s
 * `witness1Id`/`witness2Id` reference `Employee`, not `User`, so the people
 * who witness a pour are on the mine's own books.
 *
 * `Employee` carries fields setup does not ask for — phone, next of kin,
 * village, photo — and the schema holds them required, so they go down blank
 * (`components/people/employee-drawer.tsx` does the same) and the HR drawer
 * collects them later. Rule 03: this step asks only what the first pour needs —
 * a name and what they do.
 */
export async function writeGoldWitnesses(
  companyId: string,
  payload: { first?: { name?: string | null; position?: string | null }; second?: { name?: string | null; position?: string | null } },
): Promise<{ firstId: string | null; secondId: string | null; people: number }> {
  const wanted = [payload.first, payload.second].filter(
    (person) => typeof person?.name === "string" && person.name.trim() !== "",
  );
  if (wanted.length === 0) {
    throw new SetupStepRefusal("A witness needs a name", 400);
  }

  let firstId: string | null = null;
  let secondId: string | null = null;
  for (const person of wanted) {
    const { position, jobTitle } = witnessPosition(person?.position);
    const employee = await prisma.employee.create({
      data: {
        companyId,
        employeeId: await nextEmployeeId(companyId),
        name: person!.name!.trim(),
        phone: "",
        nextOfKinName: "",
        nextOfKinPhone: "",
        passportPhotoUrl: "",
        villageOfOrigin: "",
        jobTitle,
        position,
      },
      select: { id: true },
    });
    if (firstId === null) firstId = employee.id;
    else secondId = employee.id;
  }

  return { firstId, secondId, people: wanted.length };
}

/* ---------------------------------------------------------------------- *
 * Gold 3 · Gold price (SU-Gold-3): today's price per gram.
 * ---------------------------------------------------------------------- */

/**
 * Today's gold price (SU-Gold-3): a `GoldPrice` per gram US$, effective from
 * the date the owner said. Upserted on the schema's own
 * `(companyId, effectiveDate)` key, so correcting today's price rewrites today
 * rather than stacking a second one.
 */
export async function writeGoldPrice(
  companyId: string,
  payload: {
    priceUsdPerGram: number | string;
    effectiveFrom?: string | null;
    actingUserId?: string | null;
  },
): Promise<{ priceId: string; priceUsdPerGram: number; effectiveFrom: string }> {
  const price = new Prisma.Decimal(Number(payload.priceUsdPerGram));
  if (!Number.isFinite(Number(price)) || price.lessThanOrEqualTo(0)) {
    throw new SetupStepRefusal("A gold price is more than zero US$ per gram", 400);
  }
  const effectiveFrom = payload.effectiveFrom ? new Date(payload.effectiveFrom) : new Date();
  if (Number.isNaN(effectiveFrom.getTime())) {
    throw new SetupStepRefusal("Effective from is a date", 400);
  }

  // `GoldPrice.createdById` is required; the person taking setup is the one.
  const createdById =
    payload.actingUserId ??
    (await prisma.user.findFirst({
      where: { companyId, isActive: true },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    }))?.id;
  if (!createdById) {
    throw new SetupStepRefusal("A price needs a person to record it", 409);
  }

  const row = await prisma.goldPrice.upsert({
    where: { companyId_effectiveDate: { companyId, effectiveDate: effectiveFrom } },
    update: { priceUsdPerGram: price, createdById },
    create: {
      companyId,
      effectiveDate: effectiveFrom,
      priceUsdPerGram: price,
      createdById,
      note: "Today's gold price (guided setup).",
    },
    select: { id: true, priceUsdPerGram: true, effectiveDate: true },
  });

  return {
    priceId: row.id,
    priceUsdPerGram: Number(row.priceUsdPerGram),
    effectiveFrom: row.effectiveDate.toISOString(),
  };
}

/* ---------------------------------------------------------------------- *
 * Gold 4 · First pour (SU-Gold-4): record the pour.
 * ---------------------------------------------------------------------- */

/**
 * Record the first pour (SU-Gold-4): a `GoldPour` on the mine's own site,
 * witnessed by two of its own people, its valuation snapshotted off the price
 * the Gold price step wrote — the same `snapshotGoldUsdValue` the production
 * route (`/api/gold/pours`) freezes, so a reprint next year shows what the
 * pour was actually worth when it was recorded.
 *
 * Two *different* witnesses (the witnesses step's own blocked sentence):
 * the same person twice is a refusal, not a pour.
 */
export async function recordFirstPour(
  companyId: string,
  payload: {
    pourDate?: string | null;
    grossWeightGrams: number | string;
    storedIn?: string | null;
    witness1Id: string;
    witness2Id: string;
    actingUserId?: string | null;
  },
): Promise<{
  pourId: string;
  pourBarId: string;
  valueUsd: number;
  goldPriceUsdPerGram: number;
}> {
  const grossWeight = new Prisma.Decimal(Number(payload.grossWeightGrams));
  if (!Number.isFinite(Number(grossWeight)) || grossWeight.lessThanOrEqualTo(0)) {
    throw new SetupStepRefusal("A pour weighs more than nothing", 400);
  }
  const pourDate = payload.pourDate ? new Date(payload.pourDate) : new Date();
  if (Number.isNaN(pourDate.getTime())) {
    throw new SetupStepRefusal("The pour date is a date", 400);
  }
  if (payload.witness1Id === payload.witness2Id) {
    // The step's own blocked-when (SU-Map): "Fewer than two different witnesses".
    throw new SetupStepRefusal("Two different people witness a pour", 400);
  }

  // The site the pours are recorded at — the step 1 write's, else the mine's
  // first. None is the step's own blocked sentence.
  const site =
    (await prisma.site.findFirst({
      where: { companyId, isActive: true },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    })) ?? null;
  if (!site) {
    throw new SetupStepRefusal("No site or store", 409);
  }

  const [witness1, witness2] = await Promise.all([
    prisma.employee.findFirst({
      where: { id: payload.witness1Id, companyId, isActive: true },
      select: { id: true },
    }),
    prisma.employee.findFirst({
      where: { id: payload.witness2Id, companyId, isActive: true },
      select: { id: true },
    }),
  ]);
  if (!witness1 || !witness2) {
    throw new SetupStepRefusal("The witnesses have to work at this mine", 404);
  }

  // The valuation the pour carries — null when no price is on file yet.
  const valuation = await snapshotGoldUsdValue({
    companyId,
    businessDate: pourDate,
    grams: Number(grossWeight),
  });
  if (!valuation) {
    throw new SetupStepRefusal("No gold price configured — add today's price first", 409);
  }

  const pourBarId = await reserveIdentifier(prisma, { companyId, entity: "GOLD_POUR" });
  const config = await prisma.goldCompanyConfig.findUnique({
    where: { companyId },
    select: { defaultStorageLocation: true },
  });

  const pour = await prisma.goldPour.create({
    data: {
      companyId,
      siteId: site.id,
      pourBarId,
      pourDate,
      sourceType: "PRODUCTION",
      grossWeight,
      witness1Id: witness1.id,
      witness2Id: witness2.id,
      storageLocation: payload.storedIn?.trim() || config?.defaultStorageLocation || "Vault A",
      goldPriceUsdPerGram: new Prisma.Decimal(valuation.goldPriceUsdPerGram),
      valuationDate: valuation.valuationDate,
      valueUsd: new Prisma.Decimal(valuation.valueUsd),
      notes: "First pour (guided setup).",
      createdById: payload.actingUserId ?? null,
    },
    select: { id: true, pourBarId: true, valueUsd: true, goldPriceUsdPerGram: true },
  });

  return {
    pourId: pour.id,
    pourBarId: pour.pourBarId,
    valueUsd: Number(pour.valueUsd ?? 0),
    goldPriceUsdPerGram: Number(pour.goldPriceUsdPerGram ?? 0),
  };
}