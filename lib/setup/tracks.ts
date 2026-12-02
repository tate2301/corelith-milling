/**
 * Guided setup — the tracks (SU-Map), read from the data (SU-Principles 05).
 *
 * A workspace is useful on the day it opens: setup walks the owner to the
 * first sale, the first payslip or the first receipt, then leaves them in the
 * work. The tracks are the seven the board draws, in the order the owner
 * picks on Start; each stops at its first trade.
 *
 * **Done is read from the data** (rule 05): a step ticks itself when its
 * records exist — nothing is held on the screen, and a person marks done
 * only what the system cannot see. **A blocked step names who can unblock
 * it** (rule 07): the blocked sentence is the board's own, and it names the
 * role that can act.
 *
 * Server-only: every read is a Prisma count against the workspace's own
 * records. The frame and the pages read this module through `/api/setup`.
 */

import { prisma } from "@/lib/prisma";

export type SetupTrackId = "shop" | "payroll" | "school" | "gold" | "workshop" | "sales" | "general";

/** What blocks a step (rule 07): the sentence the step draws, naming who can act. */
export type SetupBlock = {
  /** The board's words: "No paired till", "Statutory tables not on file". */
  reason: string;
  /** Who can unblock it: "a manager", "an accountant", "a second person". */
  who: string;
};

/** The reader that answers whether one step is done. */
type DoneRead = (companyId: string) => Promise<boolean>;

/** The reader that answers what blocks one step, or null when nothing does. */
type BlockRead = (companyId: string) => Promise<SetupBlock | null>;

export type SetupStep = {
  id: string;
  label: string;
  /** The board's estimate, in minutes (SU-Start: "Shop · 6 steps · 18 min"). */
  minutes: number;
  done: DoneRead;
  blocked?: BlockRead;
};

export type SetupTrack = {
  id: SetupTrackId;
  label: string;
  /** Where the track stops: "The first sale at a till". */
  firstTrade: string;
  steps: SetupStep[];
};

/** The roles that can witness a pour (SU-Map: "fewer than two different witnesses"). */
const WITNESS_ROLES = ["SUPERADMIN", "MANAGER", "OPERATOR"] as const;

/** The roles that carry sales rights (SU-Map: "No user with sales rights"). */
const SALES_ROLES = ["SUPERADMIN", "MANAGER", "SALES_EXEC", "CLERK"] as const;

/** The roles that can approve pay (SU-Map: "Needs a manager", "Needs a second person"). */
const PAY_APPROVE_ROLES = ["SUPERADMIN", "MANAGER"] as const;

/** A step's done-read from a count: any record at all means done. */
const any = (read: (companyId: string) => Promise<number>): DoneRead => async (companyId) =>
  (await read(companyId)) > 0;

/** What blocks a step, read from a count: the sentence when the count is zero, nothing when it is not. */
const blockedUnless = (
  read: (companyId: string) => Promise<number>,
  sentence: SetupBlock,
): BlockRead => async (companyId) => ((await read(companyId)) > 0 ? null : sentence);

/* ---------------------------------------------------------------------- *
 * The tracks, as SU-Map draws them. The steps are the board's own, in its
 * order, with its minutes; the reads are the records their done-when names.
 * ---------------------------------------------------------------------- */

export const SETUP_TRACKS: readonly SetupTrack[] = [
  {
    id: "shop",
    label: "Shop",
    firstTrade: "The first sale at a till",
    steps: [
      {
        id: "shop-type",
        label: "Shop type",
        minutes: 1,
        done: any((companyId) => prisma.retailShopProfile.count({ where: { companyId } })),
      },
      {
        id: "your-shop",
        label: "Your shop",
        minutes: 2,
        done: any((companyId) =>
          prisma.retailShopProfile.count({ where: { companyId, defaultSiteId: { not: null } } }),
        ),
      },
      {
        id: "products",
        label: "Products and prices",
        minutes: 6,
        done: any((companyId) => prisma.productPrice.count({ where: { companyId } })),
      },
      {
        id: "tills",
        label: "Tills and payments",
        minutes: 4,
        done: any((companyId) =>
          // `pairedAt` is non-nullable: paired means nothing has unpaired it.
          prisma.retailDevice.count({ where: { companyId, unpairedAt: null } }),
        ),
      },
      {
        id: "staff",
        label: "Staff and PINs",
        minutes: 3,
        done: any((companyId) => prisma.retailTillPin.count({ where: { companyId } })),
        // Blocked only while no till is paired: a PIN is set on a till.
        blocked: blockedUnless(
          (companyId) =>
            prisma.retailDevice.count({ where: { companyId, unpairedAt: null } }),
          { reason: "No paired till", who: "the person at the till" },
        ),
      },
      {
        id: "test-sale",
        label: "A test sale",
        minutes: 2,
        done: any((companyId) => prisma.retailSale.count({ where: { companyId } })),
        // The test sale is a sale the books never see (rule 06); the flag that
        // marks one is a gap the board names (SU-Gaps) and lands with the till.
        blocked: blockedUnless(
          (companyId) =>
            prisma.retailDevice.count({ where: { companyId, unpairedAt: null } }),
          { reason: "No paired till", who: "the person at the till" },
        ),
      },
    ],
  },
  {
    id: "payroll",
    label: "Payroll",
    firstTrade: "The first payslip, the first run paid",
    steps: [
      {
        id: "employees",
        label: "Employees",
        minutes: 4,
        done: any((companyId) => prisma.employee.count({ where: { companyId } })),
      },
      {
        id: "pay",
        label: "Pay",
        minutes: 5,
        done: any((companyId) => prisma.fixedSalary.count({ where: { employee: { companyId } } })),
      },
      {
        id: "cycle",
        label: "Cycle and tax",
        minutes: 4,
        done: any((companyId) => prisma.payrollPeriod.count({ where: { companyId } })),
        blocked: blockedUnless(
          (companyId) => prisma.payeTable.count({ where: { companyId } }),
          { reason: "Statutory tables not on file", who: "an accountant" },
        ),
      },
      {
        id: "first-run",
        label: "First pay run",
        minutes: 4,
        done: any((companyId) =>
          prisma.payrollRun.count({ where: { companyId, status: "APPROVED" } }),
        ),
        blocked: blockedUnless(
          (companyId) =>
            prisma.payrollRun.count({ where: { companyId, status: { in: ["SUBMITTED", "APPROVED"] } } }),
          { reason: "No approved pay for anyone", who: "a manager" },
        ),
      },
      {
        id: "pay-out",
        label: "Pay and payslips",
        minutes: 3,
        done: any((companyId) =>
          prisma.disbursementBatch.count({ where: { companyId, status: "PAID" } }),
        ),
        // One person cannot pay alone (SU-Gaps): the step says Needs a second
        // person until a second approver exists.
        blocked: blockedUnless(
          (companyId) =>
            prisma.user.count({ where: { companyId, role: { in: [...PAY_APPROVE_ROLES] } } }),
          { reason: "Needs a second person", who: "a manager" },
        ),
      },
    ],
  },
  {
    id: "school",
    label: "School",
    firstTrade: "The first fee receipted",
    steps: [
      {
        id: "school",
        label: "School",
        minutes: 2,
        done: any((companyId) => prisma.schoolAcademicYear.count({ where: { companyId } })),
      },
      {
        id: "classes",
        label: "Classes and fees",
        minutes: 4,
        done: any((companyId) => prisma.schoolFeeStructure.count({ where: { companyId } })),
        blocked: blockedUnless(
          (companyId) => prisma.schoolTerm.count({ where: { companyId, isActive: true } }),
          { reason: "No active term", who: "a registrar" },
        ),
      },
      {
        id: "students",
        label: "Students and parents",
        minutes: 5,
        done: any((companyId) => prisma.schoolStudent.count({ where: { companyId } })),
      },
      {
        id: "first-receipt",
        label: "First receipt",
        minutes: 3,
        done: any((companyId) =>
          prisma.schoolFeeReceiptAllocation.count({
            where: { companyId, invoice: { status: "ISSUED" } },
          }),
        ),
        blocked: blockedUnless(
          (companyId) => prisma.postingRule.count({ where: { companyId, isActive: true } }),
          { reason: "No posting rule", who: "a bursar" },
        ),
      },
    ],
  },
  {
    id: "gold",
    label: "Gold mine",
    firstTrade: "The first pour recorded",
    steps: [
      {
        id: "site",
        label: "Site and store",
        minutes: 2,
        done: any((companyId) => prisma.site.count({ where: { companyId } })),
        blocked: async () => ({ reason: "No site or store", who: "an owner" }),
      },
      {
        id: "witnesses",
        label: "Witnesses",
        minutes: 2,
        // Two different witnesses: two people in the mine's own roles.
        done: async (companyId) =>
          (await prisma.user.count({
            where: { companyId, role: { in: [...WITNESS_ROLES] } },
          })) > 1,
        blocked: async () => ({ reason: "Fewer than two different witnesses", who: "an owner" }),
      },
      {
        id: "gold-price",
        label: "Gold price",
        minutes: 2,
        done: any((companyId) => prisma.goldPrice.count({ where: { companyId } })),
        blocked: async () => ({ reason: "No gold price", who: "an owner" }),
      },
      {
        id: "first-pour",
        label: "First pour",
        minutes: 3,
        done: any((companyId) => prisma.goldPour.count({ where: { companyId } })),
      },
    ],
  },
  {
    id: "workshop",
    label: "Workshop",
    firstTrade: "The first job card opened",
    steps: [
      {
        id: "site",
        label: "Site and store",
        minutes: 2,
        done: any((companyId) => prisma.site.count({ where: { companyId } })),
        blocked: async () => ({ reason: "No site or store", who: "an owner" }),
      },
      {
        id: "equipment",
        label: "Equipment",
        minutes: 3,
        done: any((companyId) => prisma.equipment.count({ where: { site: { companyId } } })),
        blocked: async () => ({ reason: "No site or store", who: "an owner" }),
      },
      {
        id: "technicians",
        label: "Technicians",
        minutes: 2,
        done: any((companyId) =>
          prisma.maintenanceTechnician.count({ where: { companyId, isActive: true } }),
        ),
      },
      {
        id: "first-job",
        label: "First job card",
        minutes: 3,
        done: any((companyId) =>
          prisma.workOrder.count({
            where: { companyId, status: { in: ["OPEN", "IN_PROGRESS", "COMPLETED"] } },
          }),
        ),
        blocked: async () => ({ reason: "No equipment", who: "a technician" }),
      },
    ],
  },
  {
    id: "sales",
    label: "Sales",
    firstTrade: "The first deal moved",
    steps: [
      {
        id: "people",
        label: "People",
        minutes: 2,
        done: any((companyId) =>
          prisma.user.count({ where: { companyId, role: { in: [...SALES_ROLES] } } }),
        ),
        blocked: async () => ({ reason: "No user with sales rights", who: "a manager" }),
      },
      {
        id: "pipeline",
        label: "Pipeline",
        minutes: 2,
        done: any((companyId) =>
          prisma.crmPipeline.count({ where: { companyId, isActive: true } }),
        ),
      },
      {
        id: "customers",
        label: "Customers",
        minutes: 3,
        done: any((companyId) => prisma.customer.count({ where: { companyId } })),
      },
      {
        id: "first-deal",
        label: "First deal",
        minutes: 3,
        // A deal has left New when it sits past the first stage of its pipeline.
        done: any((companyId) =>
          prisma.crmDeal.count({ where: { companyId, stage: { position: { gt: 0 } } } }),
        ),
        blocked: async () => ({ reason: "No user with sales rights", who: "a manager" }),
      },
    ],
  },
  {
    id: "general",
    label: "Stock and finance",
    firstTrade: "The first invoice issued",
    steps: [
      {
        id: "site",
        label: "Site and store",
        minutes: 2,
        done: any((companyId) => prisma.site.count({ where: { companyId } })),
        blocked: async () => ({ reason: "No site or store", who: "an owner" }),
      },
      {
        id: "first-item",
        label: "First item",
        minutes: 3,
        done: any((companyId) =>
          prisma.inventoryItem.count({ where: { site: { companyId } } }),
        ),
      },
      {
        id: "business",
        label: "Business and tax",
        minutes: 3,
        done: any((companyId) =>
          prisma.accountingSettings.count({
            where: { companyId, OR: [{ vatNumber: { not: null } }, { taxNumber: { not: null } }] },
          }),
        ),
      },
      {
        id: "first-invoice",
        label: "First invoice",
        minutes: 3,
        done: any((companyId) => prisma.salesInvoice.count({ where: { companyId } })),
        blocked: blockedUnless(
          (companyId) => prisma.customer.count({ where: { companyId } }),
          { reason: "No customer", who: "a bookkeeper" },
        ),
      },
    ],
  },
];

export const SETUP_TRACK_IDS: readonly SetupTrackId[] = SETUP_TRACKS.map((track) => track.id);

export function setupTrack(id: string): SetupTrack | null {
  return SETUP_TRACKS.find((track) => track.id === id) ?? null;
}

/* ---------------------------------------------------------------------- *
 * Reading the tracks (rule 05: done is read from the data)
 * ---------------------------------------------------------------------- */

export type SetupStepState = {
  id: string;
  label: string;
  minutes: number;
  done: boolean;
  /** What blocks it, when something does (rule 07). */
  blocked: SetupBlock | null;
};

export type SetupTrackState = {
  id: SetupTrackId;
  label: string;
  firstTrade: string;
  steps: SetupStepState[];
  /** The track is done when its first trade is done (rule 01). */
  done: boolean;
  /** The first step that is not done, or null — "Next: Tax and NSSA numbers". */
  next: SetupStepState | null;
  /** The board's estimate, summed: "6 steps · 18 min". */
  minutes: number;
};

/**
 * One track, read from the records. A step is done when its read says so; a
 * step that is not done carries what blocks it, read the same way. The track
 * is done when every step is (its first trade has happened).
 */
export async function readTrack(companyId: string, track: SetupTrack): Promise<SetupTrackState> {
  const steps: SetupStepState[] = [];
  for (const step of track.steps) {
    const done = await step.done(companyId);
    const blocked = done ? null : step.blocked ? await step.blocked(companyId) : null;
    steps.push({ id: step.id, label: step.label, minutes: step.minutes, done, blocked });
  }
  const next = steps.find((step) => !step.done) ?? null;
  return {
    id: track.id,
    label: track.label,
    firstTrade: track.firstTrade,
    steps,
    done: next === null,
    next,
    minutes: steps.reduce((sum, step) => sum + step.minutes, 0),
  };
}

/** Every track the workspace runs, read from the records, in the order given. */
export async function readSetup(
  companyId: string,
  ids: readonly SetupTrackId[] = SETUP_TRACK_IDS,
): Promise<SetupTrackState[]> {
  const states: SetupTrackState[] = [];
  for (const id of ids) {
    const track = setupTrack(id);
    if (track) states.push(await readTrack(companyId, track));
  }
  return states;
}