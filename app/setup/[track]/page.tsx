import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { SetupFrame } from "@/components/setup/setup-frame";
import { StepScreen } from "@/components/setup/step-screen";
import {
  RetailDoneCard,
  RetailProductsScreen,
  RetailStaffScreen,
  RetailTestSaleScreen,
  RetailTillsScreen,
  type RetailDoneSummary,
} from "@/components/setup/step-screens/retail";
import {
  PayrollCycleScreen,
  PayrollDoneCard,
  PayrollEmployeesScreen,
  PayrollPayOutScreen,
  PayrollPayScreen,
  PayrollRunScreen,
} from "@/components/setup/step-screens/payroll";
import { authOptions } from "@/lib/auth";
import { findDefaultPriceList } from "@/lib/retail/prices/change";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { prisma } from "@/lib/prisma";
import { payrollDoneSummary } from "@/lib/setup/payroll-steps";
import { readTrack, setupTrack, type SetupStep } from "@/lib/setup/tracks";

/**
 * One track's setup (SU-Principles: The frame): the 56px bar with Save and
 * exit, the steps aside, the 720px column of the current step's fields, the
 * foot with Saved, Back, Skip for now and the primary. `?step=` resumes where
 * the owner left (rule 08: leaving is never lost); without it, the first step
 * that is not done opens. A track whose every step is done shows its Done card
 * (SU-Retail-5 / SU-Payroll-3): what is ready, and the first screen of the
 * work.
 *
 * Rule 03: the step asks only what the first trade needs. Each step's screen
 * reads its own state from the records here (rule 05) and saves as it goes
 * (rule 02) through the step APIs.
 */

/** The steps whose forms live on their own surfaces until their screens land. */
const STEP_LINKS: Record<string, { label: string; href: string; words: string }> = {
  students: {
    label: "Add the students",
    href: "/schools/students",
    words: "Students and their parents live on their own page.",
  },
  "first-receipt": {
    label: "Receipt the first fee",
    href: "/schools/finance",
    words: "Fees and their receipts live on their own page.",
  },
  "first-pour": {
    label: "Record the first pour",
    href: "/gold",
    words: "The gold chain — pours, purchases, dispatches — carries it.",
  },
  "first-job": {
    label: "Open the first job card",
    href: "/maintenance/work-orders",
    words: "Job cards live on their own page.",
  },
  "first-deal": {
    label: "Add the first deal",
    href: "/crm/deals",
    words: "The pipeline carries it.",
  },
  "first-invoice": {
    label: "Issue the first invoice",
    href: "/books/invoices",
    words: "Invoices live in Books.",
  },
};

/* ── The shop track's readers (SU-Retail-1..5) ─────────────────────────── */

/** "162 products, 40 priced" — the rows the catalogue step shows back. */
async function retailProductsInitial(companyId: string) {
  const list = await findDefaultPriceList(prisma, companyId);
  const products = await prisma.product.findMany({
    where: { companyId, archivedAt: null },
    orderBy: { createdAt: "asc" },
    take: 500,
    select: { id: true, name: true, barcode: true, unit: true, unitLabel: true },
  });
  const prices = await prisma.productPrice.findMany({
    where: { companyId, ...(list ? { priceListId: list.id } : {}) },
    select: { productId: true, unitPrice: true },
  });
  const priced = new Map(prices.map((price) => [price.productId, Number(price.unitPrice)]));
  return {
    items: products.map((product) => ({
      id: product.id,
      name: product.name,
      barcode: product.barcode,
      unit: product.unitLabel ?? product.unit,
      price: priced.get(product.id) ?? null,
    })),
  };
}

/** The till step's state: the paired register, and the methods it takes. */
async function retailTillsInitial(companyId: string) {
  const [device, settings] = await Promise.all([
    prisma.retailDevice.findFirst({
      where: { companyId, unpairedAt: null },
      orderBy: { pairedAt: "asc" },
      select: { id: true, label: true, register: { select: { name: true } } },
    }),
    prisma.retailPaymentSettings.findUnique({ where: { companyId } }),
  ]);
  return {
    register: device
      ? { id: device.id, name: device.label ?? device.register.name }
      : null,
    methods: {
      cashUsd: settings?.takeCashUsd ?? true,
      cashZig: settings?.takeCashZig ?? false,
      card: settings?.takeCard ?? false,
      ecocash: settings?.takeEcocash ?? false,
      ecocashMerchantCode: settings?.ecocashMerchantCode ?? null,
    },
  };
}

/** "Who works the till?" — the people, and who of them has a PIN. */
async function retailStaffInitial(companyId: string) {
  const people = await prisma.user.findMany({
    where: { companyId, isActive: true, role: { in: ["CLERK", "MANAGER", "SUPERADMIN"] } },
    select: { id: true, name: true, role: true, retailTillPin: { select: { id: true } } },
  });
  return {
    people: people.map((person) => ({
      id: person.id,
      name: person.name,
      role: person.role,
      pinSet: person.retailTillPin !== null,
    })),
  };
}

/** The priced products there are to ring, for the test sale. */
async function retailTestSaleInitial(companyId: string, shopName: string) {
  const list = await findDefaultPriceList(prisma, companyId);
  const prices = await prisma.productPrice.findMany({
    where: { companyId, ...(list ? { priceListId: list.id } : {}) },
    select: { productId: true, unitPrice: true, product: { select: { name: true, archivedAt: true } } },
  });
  return {
    priced: prices
      .filter((price) => price.product.archivedAt === null)
      .map((price) => ({
        id: price.productId,
        name: price.product.name,
        price: Number(price.unitPrice),
      })),
    shopName,
  };
}

/** The SU-Retail-5 done card's own words, read from the records. */
async function retailDoneSummary(companyId: string): Promise<RetailDoneSummary> {
  const [company, profile] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }),
    prisma.retailShopProfile.findUnique({
      where: { companyId },
      select: { shopKind: true, businessType: true, defaultSiteId: true },
    }),
  ]);
  const [site, products, priced, device, settings, pins, testSale] = await Promise.all([
    profile?.defaultSiteId
      ? prisma.site.findUnique({
          where: { id: profile.defaultSiteId },
          select: { name: true, location: true },
        })
      : Promise.resolve(null),
    prisma.product.count({ where: { companyId, archivedAt: null } }),
    prisma.productPrice.count({ where: { companyId } }),
    prisma.retailDevice.findFirst({
      where: { companyId, unpairedAt: null },
      orderBy: { pairedAt: "asc" },
      select: { label: true, register: { select: { name: true } } },
    }),
    prisma.retailPaymentSettings.findUnique({ where: { companyId } }),
    prisma.retailTillPin.count({ where: { companyId } }),
    prisma.retailSale.count({ where: { companyId, isTest: true }, take: 1 }),
  ]);
  // The board's own line: "Till 1, cash and EcoCash".
  const methods = [
    (settings?.takeCashUsd ?? settings?.takeCashZig) && "cash",
    settings?.takeEcocash && "EcoCash",
    settings?.takeCard && "card",
  ].filter(Boolean) as string[];
  return {
    workspaceName: company?.name ?? "Your workspace",
    shopType: profile?.shopKind ?? (profile?.businessType === "LIQUOR" ? "Bottle store" : null),
    shopName: site?.name ?? null,
    shopTown: site?.location ?? null,
    products: { total: products, priced },
    till: device
      ? [device.label ?? device.register.name, ...methods].filter(Boolean).join(", ")
      : null,
    staffWithPins: pins,
    testSaleRung: testSale > 0,
  };
}

/* ── The payroll track's readers (SU-Payroll-1..3) ─────────────────────── */

const POSITION_WORD: Record<string, string> = {
  SUPPORT_STAFF: "Support staff",
  TEACHER: "Teacher",
  MANAGER: "Manager",
};

/** One employee's row in the "Who do you pay?" list. */
async function payrollEmployeesInitial(companyId: string) {
  const employees = await prisma.employee.findMany({
    where: { companyId, isActive: true },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: {
      id: true,
      name: true,
      position: true,
      jobTitle: true,
      phone: true,
      nextOfKinName: true,
      nextOfKinPhone: true,
      villageOfOrigin: true,
      passportPhotoUrl: true,
    },
  });
  return {
    people: employees.map((person) => ({
      id: person.id,
      name: person.name,
      position: person.jobTitle ?? POSITION_WORD[person.position] ?? person.position,
      siteName: null,
      complete: Boolean(
        person.phone &&
          person.nextOfKinName &&
          person.nextOfKinPhone &&
          person.villageOfOrigin &&
          person.passportPhotoUrl,
      ),
    })),
  };
}

/** "What does each person earn?" — the templates, and everyone's approved pay. */
async function payrollPayInitial(companyId: string) {
  const [templates, employees, profiles, rules] = await Promise.all([
    prisma.compensationTemplate.findMany({
      where: { companyId, isActive: true },
      select: { id: true, name: true, position: true, baseAmount: true, currency: true },
    }),
    prisma.employee.findMany({
      where: { companyId, isActive: true },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, name: true, position: true },
    }),
    prisma.compensationProfile.findMany({
      where: { employee: { companyId }, status: "ACTIVE" },
      select: { employeeId: true, baseAmount: true, currency: true, workflowStatus: true },
    }),
    prisma.compensationRule.findMany({
      where: { companyId, type: "ALLOWANCE", isActive: true },
      select: { employeeId: true, name: true, value: true },
    }),
  ]);
  const byEmployee = new Map(profiles.map((profile) => [profile.employeeId, profile]));
  return {
    templates: templates.map((template) => ({
      id: template.id,
      name: template.name,
      position: template.position ? POSITION_WORD[template.position] ?? template.position : "Support staff",
      baseAmount: Number(template.baseAmount),
      currency: template.currency,
    })),
    people: employees.map((person) => {
      const profile = byEmployee.get(person.id);
      // The template the board's select offers: the one for their position.
      const template = templates.find((candidate) => candidate.position === person.position);
      return {
        id: person.id,
        name: person.name,
        templateId: profile ? (template?.id ?? null) : null,
        approved: profile?.workflowStatus === "APPROVED",
        baseAmount: profile ? Number(profile.baseAmount) : null,
        currency: profile?.currency ?? "USD",
        extras: rules
          .filter((rule) => rule.employeeId === person.id)
          .map((rule) => ({ label: rule.name, amount: Number(rule.value) })),
      };
    }),
  };
}

/** "Pay cycle and tax" — the cycle, the statutory tables, the numbers. */
async function payrollCycleInitial(companyId: string) {
  const [company, paye, nssa, levy, employees] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { payrollCycle: true } }),
    prisma.payeTable.findFirst({
      where: { companyId, currency: "USD" },
      orderBy: { effectiveFrom: "desc" },
      select: { label: true, effectiveFrom: true },
    }),
    prisma.statutoryRate.findFirst({
      where: { companyId, key: "NSSA_POBS_EMPLOYEE" },
      orderBy: { createdAt: "desc" },
      select: { effectiveFrom: true },
    }),
    prisma.statutoryRate.findFirst({
      where: { companyId, key: "AIDS_LEVY" },
      orderBy: { createdAt: "desc" },
      select: { effectiveFrom: true },
    }),
    prisma.employee.findMany({
      where: { companyId, isActive: true },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, name: true, taxNumber: true, nssaNumber: true },
    }),
  ]);
  const from = (date: Date | null | undefined) =>
    date ? `From ${date.toLocaleDateString("en-GB", { month: "short", year: "numeric" })}` : null;
  return {
    cycle: (company ? (company.payrollCycle === "FORTNIGHTLY" ? "FORTNIGHTLY" : "MONTHLY") : null) as
      | "MONTHLY"
      | "FORTNIGHTLY"
      | null,
    paidIn: "USD" as const,
    tables: {
      paye: paye ? { label: from(paye.effectiveFrom) ?? paye.label, loaded: true } : null,
      nssa: nssa ? { label: from(nssa.effectiveFrom) ?? "NSSA", loaded: true } : null,
      levy: levy ? { label: from(levy.effectiveFrom) ?? "AIDS levy", loaded: true } : null,
    },
    people: employees.map((person) => ({
      id: person.id,
      name: person.name,
      taxNumber: person.taxNumber,
      nssaNumber: person.nssaNumber,
    })),
  };
}

/** The period's month label, as the run screens draw it. */
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "Run the first payroll" — the run, its lines, and what it waits on. */
async function payrollRunInitial(companyId: string) {
  const now = new Date();
  const [run, paye, period] = await Promise.all([
    prisma.payrollRun.findFirst({
      where: { companyId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        period: { select: { startDate: true } },
        lineItems: {
          select: {
            grossAmount: true,
            netAmount: true,
            components: { select: { statutoryKey: true, amount: true } },
            employee: { select: { name: true } },
          },
        },
      },
    }),
    prisma.payeTable.findFirst({ where: { companyId, currency: "USD" }, select: { id: true } }),
    prisma.accountingPeriod.findFirst({
      where: { companyId, status: "OPEN", startDate: { lte: now }, endDate: { gte: now } },
      select: { id: true },
    }),
  ]);
  return {
    run: run
      ? {
          id: run.id,
          label: `${MONTHS[run.period.startDate.getMonth()]} ${run.period.startDate.getFullYear()}`,
          status: run.status,
          lines: run.lineItems.map((line) => ({
            employee: line.employee.name,
            gross: Number(line.grossAmount ?? 0),
            paye: Number(
              line.components.find((part) => part.statutoryKey === "PAYE")?.amount ?? 0,
            ),
            nssa: Number(
              line.components.find((part) => part.statutoryKey === "NSSA_EMPLOYEE")?.amount ?? 0,
            ),
            net: Number(line.netAmount ?? 0),
          })),
        }
      : null,
    tablesLoaded: Boolean(paye),
    periodOpen: Boolean(period),
  };
}

/** "Pay and give out payslips" — the approved run's pay-out state. */
async function payrollPayOutInitial(companyId: string, currentUserId: string) {
  const [run, batch] = await Promise.all([
    prisma.payrollRun.findFirst({
      where: { companyId, status: { in: ["APPROVED", "POSTED"] } },
      orderBy: { approvedAt: "desc" },
      select: {
        id: true,
        period: { select: { startDate: true } },
        netTotal: true,
        approvedBy: { select: { id: true, name: true } },
      },
    }),
    prisma.disbursementBatch.findFirst({
      where: { companyId, status: "PAID" },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    }),
  ]);
  const lines = run
    ? await prisma.payrollLineItem.findMany({
        where: { runId: run.id },
        select: { employee: { select: { name: true } }, netAmount: true },
      })
    : [];
  return {
    run: run
      ? {
          id: run.id,
          label: `${MONTHS[run.period.startDate.getMonth()]} ${run.period.startDate.getFullYear()}`,
          netTotal: Number(run.netTotal ?? 0),
          currency: "USD",
        }
      : null,
    people: lines.length,
    lines: lines.map((line) => ({ name: line.employee.name, net: Number(line.netAmount ?? 0) })),
    approver: run?.approvedBy
      ? { id: run.approvedBy.id, name: run.approvedBy.name }
      : null,
    currentUserId,
    batchPaid: Boolean(batch),
  };
}

/* ── The page ───────────────────────────────────────────────────────────── */

export default async function SetupTrackPage({
  params,
  searchParams,
}: {
  params: Promise<{ track: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  const user = session.user as { id?: string; role?: string; companyId: string };
  if (!isOrgAdminRole(user.role)) redirect("/");

  const { track: wanted } = await params;
  const { step: stepParam } = await searchParams;
  const track = setupTrack(wanted);
  if (!track) notFound();

  const companyId = user.companyId;
  const state = await readTrack(companyId, track, user.id ?? null);
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true },
  });
  const workspaceName = company?.name ?? "Your workspace";

  const stepId = Array.isArray(stepParam) ? stepParam[0] : stepParam;
  const step: SetupStep | null =
    track.steps.find((candidate) => candidate.id === stepId) ??
    track.steps.find((candidate) => !state.steps.find((s) => s.id === candidate.id)?.done) ??
    null;

  // SU-Retail-5 / SU-Payroll-3: a track whose first trade has happened is
  // Done — its card names what is ready and opens the first screen of the
  // work. `?step=` still revisits any step.
  const screen: React.ReactNode = state.done && !step ? (
    track.id === "shop" ? (
      <RetailDoneCard summary={await retailDoneSummary(companyId)} />
    ) : track.id === "payroll" ? (
      <PayrollDoneCard summary={await payrollDoneSummary(companyId)} />
    ) : (
      <p className="text-sm text-[var(--ink-2)]">
        {track.label} is set up — {state.firstTrade.toLowerCase()}.
      </p>
    )
  ) : !step ? null : track.id === "shop" ? (
    step.id === "shop-type" ? (
      <ShopTypeScreen companyId={companyId} />
    ) : step.id === "your-shop" ? (
      <YourShopScreen companyId={companyId} workspaceName={workspaceName} />
    ) : step.id === "products" ? (
      <RetailProductsScreen initial={await retailProductsInitial(companyId)} />
    ) : step.id === "tills" ? (
      <RetailTillsScreen initial={await retailTillsInitial(companyId)} />
    ) : step.id === "staff" ? (
      <RetailStaffScreen initial={await retailStaffInitial(companyId)} />
    ) : step.id === "test-sale" ? (
      <RetailTestSaleScreen initial={await retailTestSaleInitial(companyId, workspaceName)} />
    ) : null
  ) : track.id === "payroll" ? (
    step.id === "employees" ? (
      <PayrollEmployeesScreen initial={await payrollEmployeesInitial(companyId)} />
    ) : step.id === "pay" ? (
      <PayrollPayScreen initial={await payrollPayInitial(companyId)} />
    ) : step.id === "cycle" ? (
      <PayrollCycleScreen initial={await payrollCycleInitial(companyId)} />
    ) : step.id === "first-run" ? (
      <PayrollRunScreen initial={await payrollRunInitial(companyId)} />
    ) : step.id === "pay-out" ? (
      <PayrollPayOutScreen
        initial={await payrollPayOutInitial(companyId, user.id ?? "")}
      />
    ) : null
  ) : STEP_LINKS[step.id] ? (
    <StepScreen screen={{ kind: "link", ...STEP_LINKS[step.id]! }} />
  ) : (
    <StepScreen
      screen={{
        kind: "link",
        label: "Open the work",
        href: "/",
        words: `${state.firstTrade}. The work's own screens carry it from here.`,
      }}
    />
  );

  return (
    <SetupFrame
      track={state}
      workspaceName={workspaceName}
      initialStepId={step?.id ?? null}
    >
      {screen}
    </SetupFrame>
  );
}

/* ── The two quick forms' own initial reads (SU-Retail-1) ──────────────── */

/** Shop type: the kind the owner picked, read back off the profile. */
async function ShopTypeScreen({ companyId }: { companyId: string }) {
  const profile = await prisma.retailShopProfile.findUnique({
    where: { companyId },
    select: { shopKind: true, businessType: true },
  });
  const chosen =
    profile?.shopKind ?? (profile ? (profile.businessType === "LIQUOR" ? "BOTTLE_STORE" : "GENERAL_DEALER") : null);
  return <StepScreen screen={{ kind: "shop-type", chosen }} />;
}

/** Your shop: the first site's own words, read back for the form. */
async function YourShopScreen({
  companyId,
  workspaceName,
}: {
  companyId: string;
  workspaceName: string;
}) {
  const [profile, settings] = await Promise.all([
    prisma.retailShopProfile.findUnique({
      where: { companyId },
      select: { defaultSiteId: true },
    }),
    prisma.retailReceiptSettings.findUnique({ where: { companyId }, select: { footer: true } }),
  ]);
  const site = profile?.defaultSiteId
    ? await prisma.site.findUnique({
        where: { id: profile.defaultSiteId },
        select: { name: true, location: true, phone: true },
      })
    : null;
  return (
    <StepScreen
      screen={{
        kind: "your-shop",
        name: site?.name ?? workspaceName,
        town: site?.location?.split(",")[0]?.trim() ?? "",
        phone: site?.phone ?? "",
        address: site?.location?.split(",")?.slice(1)?.join(",")?.trim() ?? "",
        receiptFooter: settings?.footer ?? "",
      }}
    />
  );
}