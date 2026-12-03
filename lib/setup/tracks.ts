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

/** What a step's read answers: done, and the figure it earned (SU-Home: a done step shows its result — "Grocery", "162 products", "Till 1"). */
export type StepRead = { done: boolean; figure: string | null };

/** The reader that answers whether one step is done, and with what figure. */
type DoneRead = (companyId: string) => Promise<boolean | StepRead>;

/** The reader that answers what blocks one step, or null when nothing does. */
type BlockRead = (companyId: string, actingUserId?: string | null) => Promise<SetupBlock | null>;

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

/** A done-read with the figure its records earn: "162 products", "4 approved". */
const withFigure = (
  read: (companyId: string) => Promise<StepRead>,
): DoneRead => async (companyId) => read(companyId);

/** A count read with its figure: done when any exist, the count as the figure. */
const counted = (
  read: (companyId: string) => Promise<number>,
  words: (count: number) => string,
): DoneRead => async (companyId) => {
  const count = await read(companyId);
  return { done: count > 0, figure: count > 0 ? words(count) : null };
};

/** What blocks a step, read from a count: the sentence when the count is zero, nothing when it is not. */
const blockedUnless = (
  read: (companyId: string, actingUserId?: string | null) => Promise<number>,
  sentence: SetupBlock,
): BlockRead => async (companyId, actingUserId) =>
  (await read(companyId, actingUserId)) > 0 ? null : sentence;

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
        // SU-Home: "Shop type / Grocery" — the kind the owner picked.
        done: withFigure(async (companyId) => {
          const profile = await prisma.retailShopProfile.findUnique({
            where: { companyId },
            select: { shopKind: true, businessType: true },
          });
          const done = Boolean(profile);
          return { done, figure: profile?.shopKind ?? (profile?.businessType === "LIQUOR" ? "Bottle store" : done ? "General dealer" : null) };
        }),
      },
      {
        id: "your-shop",
        label: "Your shop",
        minutes: 2,
        // SU-Retail-1's done card: "Your shop: Hillside, Harare".
        done: withFigure(async (companyId) => {
          const site = await prisma.site.findFirst({
            where: { company: { id: companyId }, isActive: true },
            orderBy: { createdAt: "asc" },
            select: { name: true, location: true },
          });
          return { done: Boolean(site), figure: site ? [site.name, site.location].filter(Boolean).join(", ") : null };
        }),
      },
      {
        id: "products",
        label: "Products and prices",
        minutes: 6,
        // SU-Retail-5: "Products: 162, 40 priced".
        done: withFigure(async (companyId) => {
          const [total, priced] = await Promise.all([
            prisma.product.count({ where: { companyId, isActive: true } }),
            prisma.productPrice.count({ where: { companyId } }),
          ]);
          return { done: priced > 0, figure: priced > 0 ? `${total}, ${priced} priced` : null };
        }),
      },
      {
        id: "tills",
        label: "Tills and payments",
        minutes: 4,
        // SU-Retail-5: "Till 1, cash and EcoCash".
        done: withFigure(async (companyId) => {
          const device = await prisma.retailDevice.findFirst({
            where: { companyId, unpairedAt: null },
            select: { label: true, register: { select: { name: true } } },
          });
          return {
            done: Boolean(device),
            figure: device?.label ?? device?.register.name ?? null,
          };
        }),
      },
      {
        id: "staff",
        label: "Staff and PINs",
        minutes: 3,
        // SU-Retail-5: "Staff: 3 with PINs".
        done: counted(
          (companyId) => prisma.retailTillPin.count({ where: { companyId } }),
          (n) => `${n} with PINs`,
        ),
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
        // SU-Retail-5: "Test sale: Rung and printed" — only a test one counts.
        done: counted(
          (companyId) => prisma.retailSale.count({ where: { companyId, isTest: true } }),
          () => "Rung and printed",
        ),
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
        // SU-Payroll-3: "Employees: 4 people".
        done: counted(
          (companyId) => prisma.employee.count({ where: { companyId, isActive: true } }),
          (n) => `${n} ${n === 1 ? "person" : "people"}`,
        ),
      },
      {
        id: "pay",
        label: "Pay",
        minutes: 5,
        // SU-Payroll-3: "Pay: 4 approved".
        done: counted(
          (companyId) => prisma.fixedSalary.count({ where: { employee: { companyId, isActive: true } } }),
          (n) => `${n} approved`,
        ),
      },
      {
        id: "cycle",
        label: "Cycle and tax",
        minutes: 4,
        // SU-Payroll-3: "Cycle and tax: Monthly · 2 numbers missing".
        done: withFigure(async (companyId) => {
          const [periods, missing] = await Promise.all([
            prisma.payrollPeriod.count({ where: { companyId } }),
            prisma.employee.count({
              where: { companyId, isActive: true, OR: [{ taxNumber: null }, { nssaNumber: null }] },
            }),
          ]);
          const cycle = await prisma.company.findUnique({ where: { id: companyId }, select: { payrollCycle: true } });
          const word = cycle?.payrollCycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly";
          return {
            done: periods > 0,
            figure: periods > 0 ? `${word}${missing > 0 ? ` · ${missing} number${missing === 1 ? "" : "s"} missing` : ""}` : null,
          };
        }),
        blocked: blockedUnless(
          (companyId) => prisma.payeTable.count({ where: { companyId } }),
          { reason: "Statutory tables not on file", who: "an accountant" },
        ),
      },
      {
        id: "first-run",
        label: "First pay run",
        minutes: 4,
        // SU-Payroll-3: "First pay run: November 2026, approved".
        done: withFigure(async (companyId) => {
          const run = await prisma.payrollRun.findFirst({
            where: { companyId, status: { in: ["APPROVED", "POSTED"] } },
            orderBy: { createdAt: "desc" },
            select: { period: { select: { startDate: true } } },
          });
          const months = [
            "January", "February", "March", "April", "May", "June",
            "July", "August", "September", "October", "November", "December",
          ];
          return {
            done: Boolean(run),
            figure: run
              ? `${months[run.period.startDate.getMonth()]} ${run.period.startDate.getFullYear()}, approved`
              : null,
          };
        }),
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
        // SU-Payroll-3: "Paid: US$ 1,179.50, cash".
        done: withFigure(async (companyId) => {
          const batch = await prisma.disbursementBatch.findFirst({
            where: { companyId, status: "PAID" },
            orderBy: { createdAt: "desc" },
            select: { totalAmount: true, currency: true, method: true },
          });
          return {
            done: Boolean(batch),
            figure: batch
              ? `${batch.currency} ${Number(batch.totalAmount).toLocaleString("en-US", { minimumFractionDigits: 2 })}, ${batch.method.toLowerCase()}`
              : null,
          };
        }),
        // One person cannot pay alone (SU-Gaps #6): the step says Needs a second
        // person until an approver OTHER THAN the person reading exists — a
        // solo owner cannot approve their own payout (the batch API refuses it).
        blocked: blockedUnless(
          (companyId, actingUserId) =>
            prisma.user.count({
              where: {
                companyId,
                isActive: true,
                role: { in: [...PAY_APPROVE_ROLES] },
                ...(actingUserId ? { id: { not: actingUserId } } : {}),
              },
            }),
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
        // SU-Map: "Blocked until … No customer. No open period" — the period
        // an entry falls in has to be open (SU-Gaps #11).
        blocked: async (companyId) => {
          const customers = await prisma.customer.count({ where: { companyId } });
          if (customers === 0) return { reason: "No customer", who: "a bookkeeper" };
          const now = new Date();
          const open = await prisma.accountingPeriod.count({
            where: {
              companyId,
              status: "OPEN",
              startDate: { lte: now },
              endDate: { gte: now },
            },
          });
          return open === 0
            ? { reason: "No open period", who: "an accountant" }
            : null;
        },
      },
    ],
  },
];

export const SETUP_TRACK_IDS: readonly SetupTrackId[] = SETUP_TRACKS.map((track) => track.id);

/** The board's track ids mapped onto the platform's verticals (`lib/platform/verticals.ts`), for reading the owner's picks back. */
export const TRACK_TO_VERTICAL: Record<SetupTrackId, string> = {
  shop: "RETAIL",
  payroll: "PAYROLL",
  school: "SCHOOLS",
  gold: "GOLD",
  workshop: "WORKSHOP",
  sales: "CRM",
  general: "GENERAL",
};

/** The verticals a workspace could run mapped back onto the board's tracks. */
const VERTICAL_TO_TRACK: Record<string, SetupTrackId> = Object.fromEntries(
  Object.entries(TRACK_TO_VERTICAL).map(([track, vertical]) => [vertical, track as SetupTrackId]),
);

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
  /**
   * What the step's records earned (SU-Home: a done step shows its result —
   * "Grocery", "162 products", "4 approved"), or null when it is not done.
   */
  figure: string | null;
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
 *
 * `actingUserId` is the person reading (rule 07: a blocked step names who can
 * unblock it — and whether THIS person is one of them).
 */
export async function readTrack(
  companyId: string,
  track: SetupTrack,
  actingUserId?: string | null,
): Promise<SetupTrackState> {
  const steps: SetupStepState[] = [];
  for (const step of track.steps) {
    const read = await step.done(companyId);
    const done = typeof read === "boolean" ? read : read.done;
    const figure = typeof read === "boolean" ? null : read.figure;
    const blocked = done ? null : step.blocked ? await step.blocked(companyId, actingUserId) : null;
    steps.push({ id: step.id, label: step.label, minutes: step.minutes, done, figure, blocked });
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

/**
 * Every track the workspace runs, read from the records, in the order the
 * owner picked them (SU-Map: "in the order the owner picks" — Start wrote the
 * positions onto the verticals), or the given ids when they name them.
 */
export async function readSetup(
  companyId: string,
  ids?: readonly SetupTrackId[],
  actingUserId?: string | null,
): Promise<SetupTrackState[]> {
  const picked = ids
    ? Promise.resolve(new Map(ids.map((id, index) => [TRACK_TO_VERTICAL[id] ?? id, index] as const)))
    : prisma.companyVertical
        .findMany({ where: { companyId }, orderBy: { position: "asc" }, select: { vertical: true } })
        .then((rows) => new Map(rows.map((row, index) => [row.vertical, index] as const)));
  const positions = await picked;
  const runOrder = [...positions.keys()]
    .map((vertical) => VERTICAL_TO_TRACK[vertical as keyof typeof VERTICAL_TO_TRACK])
    .filter((id): id is SetupTrackId => Boolean(id));
  const order = runOrder.length > 0 ? runOrder : (ids ?? SETUP_TRACK_IDS);
  const states: SetupTrackState[] = [];
  for (const id of order) {
    const track = setupTrack(id);
    if (track) states.push(await readTrack(companyId, track, actingUserId));
  }
  return states;
}