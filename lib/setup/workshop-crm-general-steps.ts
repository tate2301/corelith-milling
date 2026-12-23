/**
 * Guided setup — the workshop, sales (CRM) and general tracks' writes
 * (SU-Workshop-1/2/3/4, SU-CRM-1/2/3/4, SU-General-1/2/3/4).
 *
 * One server-side function per step, each taking `(companyId, payload)` and
 * writing only its own step's records. The read model (`lib/setup/tracks.ts`)
 * ticks each step from what these leave behind — a site, a piece of equipment,
 * a technician, an OPEN job card, a sales person, a pipeline, a customer, a
 * deal, an item, the tax numbers, an issued invoice. The screens in
 * `components/setup/step-screens/{workshop,crm,general}.tsx` post to
 * `/api/setup/step/workshop-crm-general`, which dispatches here; nothing in
 * this file knows about HTTP.
 *
 * Nothing is rewritten that already exists:
 *  - the first invoice is issued through the books' own core
 *    (`createSalesInvoice`, `lib/books/create-invoice.ts`) — numbered at issue,
 *    posted and fiscalised exactly as Books issues one;
 *  - the period the invoice falls in is opened with `ensurePeriodForDate`
 *    (`lib/accounting/ledger.ts`), the existing find-or-create OPEN path
 *    (SU-Gaps #11), not a second one;
 *  - the CRM's client and person numbers come from `reserveIdentifier`
 *    (`lib/id-generator.ts`), the same series `/crm` reads;
 *  - the job card's invoice-from-a-job lives where SU-Gaps said it does
 *    (`app/api/v2/crm/work-orders/[id]/invoice/route.ts`); setup only opens the
 *    card, it never bills from it.
 */

import { Prisma } from "@prisma/client";
import type { EmployeePosition } from "@prisma/client";

import { ensurePeriodForDate } from "@/lib/accounting/ledger";
import { InvoiceRefused, createSalesInvoice } from "@/lib/books/create-invoice";
import { reserveIdentifier } from "@/lib/id-generator";
import { money, quantity } from "@/lib/money";
import { prisma } from "@/lib/prisma";

/**
 * A refusal the API translates, not a crash. `status` is the HTTP status the
 * route answers with (the payroll track's own convention,
 * `lib/setup/payroll-steps.ts`): 400 for a payload the board would not ask
 * for, 404 when the record is not this workspace's, 409 when the record's
 * state refuses.
 */
export class SetupStepRefusal extends Error {
  constructor(message: string, readonly status: number = 409) {
    super(message);
    this.name = "SetupStepRefusal";
  }
}

/** The books' own refusal, re-exported so the route can translate both alike. */
export { InvoiceRefused };

type Tx = Prisma.TransactionClient;

/* ---------------------------------------------------------------------- *
 * Shared: codes, sites and stores
 * ---------------------------------------------------------------------- */

/** "Hino 500" → "Hino-500" — a code a person can read off a label. */
function slug(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** A code no record of the company has: the name's, then -2, -3… */
async function freeCode(
  taken: (code: string) => Promise<boolean>,
  base: string,
  fallback: string,
): Promise<string> {
  const seed = slug(base) || fallback;
  for (let n = 1; ; n += 1) {
    const code = n === 1 ? seed : `${seed}-${n}`;
    if (!(await taken(code))) return code;
  }
}

/** The workspace's site: the one asked for (when it is this workspace's), its first, or a new one. */
async function workspaceSite(
  tx: Tx,
  companyId: string,
  siteId?: string | null,
): Promise<{ id: string; name: string }> {
  if (siteId) {
    const asked = await tx.site.findFirst({ where: { id: siteId, companyId }, select: { id: true, name: true } });
    if (asked) return asked;
  }
  const first = await tx.site.findFirst({
    where: { companyId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  if (first) return first;
  const code = await freeCode(
    (candidate) => tx.site.findFirst({ where: { companyId, code: candidate }, select: { id: true } }).then(Boolean),
    "Site",
    "SITE",
  );
  return tx.site.create({ data: { companyId, name: "Main", code }, select: { id: true, name: true } });
}

/** The site's store: the one named, the site's first active place, or a new "Main store". */
async function siteStore(
  tx: Tx,
  siteId: string,
  store?: string | null,
): Promise<{ id: string; name: string }> {
  const named = store?.trim();
  if (named) {
    const asked = await tx.stockLocation.findFirst({
      where: { siteId, name: { equals: named, mode: "insensitive" }, isActive: true },
      select: { id: true, name: true },
    });
    if (asked) return asked;
  }
  const first = await tx.stockLocation.findFirst({
    where: { siteId, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  if (first && !named) return first;
  const name = named ?? first?.name ?? "Main store";
  const code = await freeCode(
    (candidate) =>
      tx.stockLocation.findFirst({ where: { siteId, code: candidate }, select: { id: true } }).then(Boolean),
    name,
    "MAIN",
  );
  return tx.stockLocation.create({ data: { siteId, code, name }, select: { id: true, name: true } });
}

/** `EMP-0001`, `EMP-0002`… — the same sequence HR's own route generates. */
async function nextEmployeeId(tx: Tx, companyId: string): Promise<string> {
  const rows = await tx.employee.findMany({ where: { companyId }, select: { employeeId: true } });
  let max = 0;
  const existing = new Set<string>();
  for (const row of rows) {
    existing.add(row.employeeId);
    const match = row.employeeId.match(/^EMP-(\d+)$/i);
    if (match) max = Math.max(max, Number(match[1]));
  }
  for (let n = max + 1; ; n += 1) {
    const candidate = `EMP-${String(n).padStart(4, "0")}`;
    if (!existing.has(candidate)) return candidate;
  }
}

/* ---------------------------------------------------------------------- *
 * 1 · Site and store (SU-Workshop-1, SU-General-1)
 * ---------------------------------------------------------------------- */

/**
 * The workshop's site and its store (SU-Workshop-1: "Where do you work?"
 * — Workshop, Store): a `Site` and, inside it, the store `StockLocation` the
 * equipment and the parts point at.
 */
export const writeWorkshopSite = (companyId: string, payload: { name?: string | null; store?: string | null }) =>
  writeSiteAndStore(companyId, payload, "Workshop");

/**
 * The stock's site and its store (SU-General-1: "Where is the stock?" —
 * Site, Store): the same write, the general track's own words.
 */
export const writeGeneralSite = (companyId: string, payload: { name?: string | null; store?: string | null }) =>
  writeSiteAndStore(companyId, payload, "Main");

async function writeSiteAndStore(
  companyId: string,
  payload: { name?: string | null; store?: string | null },
  fallbackName: string,
): Promise<{ siteId: string; name: string; storeId: string; store: string }> {
  return prisma.$transaction(async (tx) => {
    const name = payload.name?.trim() || fallbackName;
    const code = await freeCode(
      (candidate) =>
        tx.site.findFirst({ where: { companyId, code: candidate }, select: { id: true } }).then(Boolean),
      name,
      "SITE",
    );
    const site = await tx.site.create({
      data: { companyId, name, code },
      select: { id: true, name: true },
    });
    const store = await siteStore(tx, site.id, payload.store ?? "Main store");
    return { siteId: site.id, name: site.name, storeId: store.id, store: store.name };
  });
}

/* ---------------------------------------------------------------------- *
 * 2 · Equipment (SU-Workshop-2)
 * ---------------------------------------------------------------------- */

/** What one row of the equipment list is: a name and the workshop's own kind. */
export type EquipmentDraft = {
  name: string;
  kind: "VEHICLE" | "GENERATOR" | "OTHER";
  siteId?: string | null;
};

/** The category a kind means on the equipment row (`Equipment.category` is the mine's own list; the workshop's is these). */
const CATEGORY_OF_KIND: Record<EquipmentDraft["kind"], string> = {
  VEHICLE: "VEHICLE",
  GENERATOR: "GENERATOR",
  OTHER: "OTHER",
};

/**
 * What the workshop repairs (SU-Workshop-2): an `Equipment` row per item, its
 * category from the kind the owner picked — Vehicle, Generator or Other —
 * and the register's two tabs (`EquipmentKind`) set from the same pick: a
 * vehicle is on the road, everything else is a machine in the plant.
 */
export async function writeEquipment(
  companyId: string,
  payload: { items: EquipmentDraft[] },
): Promise<{ created: Array<{ id: string; name: string; category: string; siteId: string }> }> {
  return prisma.$transaction(async (tx) => {
    const created: Array<{ id: string; name: string; category: string; siteId: string }> = [];
    for (const draft of payload.items) {
      const name = draft.name.trim();
      if (!name) continue;
      const site = await workspaceSite(tx, companyId, draft.siteId ?? null);
      const store = await siteStore(tx, site.id, null);
      const code = await freeCode(
        (candidate) =>
          tx.equipment
            .findFirst({ where: { siteId: site.id, equipmentCode: candidate }, select: { id: true } })
            .then(Boolean),
        name,
        "EQUIP",
      );
      const row = await tx.equipment.create({
        data: {
          // No companyId of its own: the equipment belongs to its site.
          equipmentCode: code,
          name,
          category: CATEGORY_OF_KIND[draft.kind],
          siteId: site.id,
          locationId: store.id,
          kind: draft.kind === "VEHICLE" ? "VEHICLE" : "MACHINE",
          isActive: true,
        },
        select: { id: true, name: true, category: true, siteId: true },
      });
      created.push(row);
    }
    if (created.length === 0) {
      throw new SetupStepRefusal("Name at least one thing you repair", 400);
    }
    return { created };
  });
}

/* ---------------------------------------------------------------------- *
 * 3 · Technicians (SU-Workshop-3)
 * ---------------------------------------------------------------------- */

const TECHNICIAN_POSITIONS: ReadonlySet<string> = new Set([
  "MANAGER",
  "SUPERVISOR",
  "CLERK",
  "SUPPORT_STAFF",
  "ACCOUNTANT",
  "ADMINISTRATOR",
  "STOREKEEPER",
  "BUYER",
  "CASHIER",
  "SALES_REP",
  "DRIVER",
  "TECHNICIAN",
  "OPERATOR",
] as const satisfies ReadonlyArray<EmployeePosition>);

/**
 * Who does the repairs (SU-Workshop-3): an `Employee` — the position the board
 * types, "Technician" — and the `MaintenanceTechnician` the work orders point
 * at. The payroll identity columns (`phone`, next of kin, `villageOfOrigin`,
 * `passportPhotoUrl`) are required by the schema but are not this step's to
 * ask (rule 03): they stay blank until payroll or HR fills them.
 */
export async function writeTechnician(
  companyId: string,
  payload: { name: string; position?: string | null },
): Promise<{ employeeId: string; technicianId: string; name: string; position: string }> {
  return prisma.$transaction(async (tx) => {
    const name = payload.name?.trim() ?? "";
    if (!name) throw new SetupStepRefusal("A person needs a name", 400);

    const typed = payload.position?.trim() ?? "";
    const position = (TECHNICIAN_POSITIONS.has(typed.toUpperCase()) ? typed.toUpperCase() : "TECHNICIAN") as EmployeePosition;

    const employee = await tx.employee.create({
      data: {
        companyId,
        employeeId: await nextEmployeeId(tx, companyId),
        name,
        phone: "",
        nextOfKinName: "",
        nextOfKinPhone: "",
        passportPhotoUrl: "",
        villageOfOrigin: "",
        position,
      },
      select: { id: true, name: true },
    });

    const technician = await tx.maintenanceTechnician.create({
      data: {
        companyId,
        employeeId: employee.id,
        // "Diesel mechanic", "Electrician", "Millwright" — the trade, free text.
        trade: typed || null,
        isActive: true,
      },
      select: { id: true },
    });

    return { employeeId: employee.id, technicianId: technician.id, name: employee.name, position };
  });
}

/* ---------------------------------------------------------------------- *
 * 4 · First job card (SU-Workshop-4)
 * ---------------------------------------------------------------------- */

/**
 * Open the first job card (SU-Workshop-4): a `WorkOrder` on this workspace's
 * equipment, `status` OPEN and the priority the owner picked — Normal or
 * Urgent. The card's issue ("What is wrong") is the board's own field.
 *
 * Invoicing a finished job is not here and is not rebuilt: it lives at
 * `app/api/v2/crm/work-orders/[id]/invoice/route.ts` (SU-Gaps: "an Invoice
 * action on a completed job card").
 */
export async function openFirstJobCard(
  companyId: string,
  payload: {
    equipmentId: string;
    issue: string;
    technicianId?: string | null;
    priority?: string | null;
  },
): Promise<{ workOrderId: string; status: "OPEN"; priority: "NORMAL" | "URGENT"; equipmentName: string }> {
  const issue = payload.issue?.trim() ?? "";
  if (!issue) throw new SetupStepRefusal("Say what is wrong with it", 400);
  const priority = payload.priority === "URGENT" ? "URGENT" : "NORMAL";

  return prisma.$transaction(async (tx) => {
    const equipment = await tx.equipment.findFirst({
      where: { id: payload.equipmentId, site: { companyId } },
      select: { id: true, name: true },
    });
    if (!equipment) throw new SetupStepRefusal("Not equipment this workshop repairs", 404);

    let technicianId: string | null = null;
    if (payload.technicianId) {
      const technician = await tx.employee.findFirst({
        where: { id: payload.technicianId, companyId, isActive: true },
        select: { id: true },
      });
      if (!technician) throw new SetupStepRefusal("Not a technician this workspace has", 404);
      technicianId = technician.id;
    }

    const workOrder = await tx.workOrder.create({
      data: {
        companyId,
        equipmentId: equipment.id,
        issue,
        downtimeStart: new Date(),
        technicianId,
        status: "OPEN",
        priority,
        kind: "BREAKDOWN",
      },
      select: { id: true },
    });

    return { workOrderId: workOrder.id, status: "OPEN" as const, priority, equipmentName: equipment.name };
  });
}

/* ---------------------------------------------------------------------- *
 * 1 · People (SU-CRM-1)
 * ---------------------------------------------------------------------- */

/** The roles that carry sales rights (`lib/setup/tracks.ts`'s own list). */
const SALES_ROLES: ReadonlySet<string> = new Set(["SUPERADMIN", "MANAGER", "SALES_EXEC", "CLERK"]);

/**
 * Who sells (SU-CRM-1): a `User` in one of the roles that carry sales rights —
 * the board's rows are "You / Owner", "Sales". An invite by email where one is
 * given; the account is made now, exactly as the retail track makes a person.
 */
export async function inviteSeller(
  companyId: string,
  payload: { name: string; email?: string | null; role?: string | null },
): Promise<{ userId: string; name: string; role: string }> {
  const name = payload.name?.trim() ?? "";
  if (!name) throw new SetupStepRefusal("A person needs a name", 400);
  const role = payload.role?.trim().toUpperCase() ?? "";
  if (role && !SALES_ROLES.has(role)) {
    throw new SetupStepRefusal("Not a role that carries sales rights", 400);
  }
  // The roles the read model counts as carrying sales rights (`SALES_ROLES`),
  // all of them `UserRole`'s own values.
  const chosen = (role || "SALES_EXEC") as "SUPERADMIN" | "MANAGER" | "SALES_EXEC" | "CLERK";

  const user = await prisma.user.create({
    data: {
      email: payload.email?.trim() || null,
      name,
      role: chosen,
      companyId,
    },
    select: { id: true, name: true, role: true },
  });
  return { userId: user.id, name: user.name, role: user.role };
}

/* ---------------------------------------------------------------------- *
 * 2 · Pipeline (SU-CRM-2)
 * ---------------------------------------------------------------------- */

/** One stage of the pipeline the screen edits: a name, its probability, and what it requires. */
export type PipelineStageDraft = {
  name: string;
  probability: number;
  status?: "OPEN" | "WON" | "LOST";
  requiresSiteVisit?: boolean;
  requiresQuotation?: boolean;
};

/**
 * The board's own pipeline (SU-CRM-2): "Your pipeline / New 10% / Contacted
 * 20% / Qualified 40% / Site visit — needs a visit — 55% / Quoted — needs a
 * quote — 70% / Invoiced 90% / Won 100%".
 */
export const DEFAULT_PIPELINE_STAGES: readonly PipelineStageDraft[] = [
  { name: "New", probability: 10 },
  { name: "Contacted", probability: 20 },
  { name: "Qualified", probability: 40 },
  { name: "Site visit", probability: 55, requiresSiteVisit: true },
  { name: "Quoted", probability: 70, requiresQuotation: true },
  { name: "Invoiced", probability: 90 },
  { name: "Won", probability: 100, status: "WON" },
];

/**
 * The workspace's pipeline (SU-CRM-2): the board's seven stages with the
 * board's probabilities — or the owner's own, when the screen sends them —
 * on a `CrmPipeline` marked default and active, so new deals land in it.
 *
 * Idempotent: a default active pipeline is returned as it stands, twice in a
 * row if asked; the stages are only written once.
 */
export async function writePipeline(
  companyId: string,
  payload: { stages?: PipelineStageDraft[] },
): Promise<{
  pipelineId: string;
  stages: Array<{ id: string; name: string; probability: number; position: number }>;
}> {
  const stages = payload.stages?.filter((stage) => stage.name.trim()) ?? [];
  const drafts = stages.length > 0 ? stages : [...DEFAULT_PIPELINE_STAGES];
  for (const stage of drafts) {
    if (!Number.isFinite(stage.probability) || stage.probability < 0 || stage.probability > 100) {
      throw new SetupStepRefusal("A stage's probability is 0 to 100", 400);
    }
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.crmPipeline.findFirst({
      where: { companyId, isActive: true },
      orderBy: [{ isDefault: "desc" }, { position: "asc" }],
      select: {
        id: true,
        stages: { orderBy: { position: "asc" }, select: { id: true, name: true, probability: true, position: true } },
      },
    });
    if (existing && existing.stages.length > 0) {
      return { pipelineId: existing.id, stages: existing.stages };
    }

    // The pipeline new deals land in when none is chosen.
    await tx.crmPipeline.updateMany({ where: { companyId, isDefault: true }, data: { isDefault: false } });
    const pipeline = await tx.crmPipeline.create({
      data: { companyId, name: "Sales pipeline", isDefault: true, isActive: true, position: 0 },
      select: { id: true },
    });

    const written: Array<{ id: string; name: string; probability: number; position: number }> = [];
    for (const [position, draft] of drafts.entries()) {
      const stage = await tx.crmPipelineStage.create({
        data: {
          companyId,
          pipelineId: pipeline.id,
          name: draft.name.trim(),
          position,
          status: draft.status ?? "OPEN",
          probability: Math.round(draft.probability),
          requiresSiteVisit: draft.requiresSiteVisit ?? false,
          requiresQuotation: draft.requiresQuotation ?? false,
        },
        select: { id: true, name: true, probability: true, position: true },
      });
      written.push(stage);
    }
    return { pipelineId: pipeline.id, stages: written };
  });
}

/* ---------------------------------------------------------------------- *
 * 3 · Customers (SU-CRM-3)
 * ---------------------------------------------------------------------- */

/** One row of the imported CSV: the customer's name, a contact and a phone. */
export type CustomerRow = { name: string; contact?: string | null; phone?: string | null };

/**
 * Bring your customers (SU-CRM-3): the CSV's rows as the board's mapping sends
 * them — Name → Company, Contact → First name, Phone → Phone — written to the
 * three records that read them:
 *
 *  - a `Customer`, the accounting side's own record — the step's done-when
 *    (`lib/setup/tracks.ts`) and the invoice's addressee;
 *  - a `CrmClient`, the `/crm` companies page's record, linked to it;
 *  - a `CrmPerson`, the contact, on the client.
 *
 * Idempotent-ish: a name the workspace already has keeps its row.
 */
export async function importCustomers(
  companyId: string,
  payload: { rows: CustomerRow[] },
): Promise<{ imported: number; customers: number; clients: number; people: number }> {
  return prisma.$transaction(async (tx) => {
    let customers = 0;
    let clients = 0;
    let people = 0;
    let imported = 0;

    for (const row of payload.rows) {
      const name = row.name?.trim() ?? "";
      if (!name) continue;
      imported += 1;
      const phone = row.phone?.trim() || null;
      const contact = row.contact?.trim() || null;

      // The accounting customer: find-or-create by name (the gold convention).
      let customer = await tx.customer.findFirst({
        where: { companyId, name: { equals: name, mode: "insensitive" }, archivedAt: null },
        select: { id: true },
      });
      if (!customer) {
        customer = await tx.customer.create({
          data: { companyId, name, phone, contactName: contact, isActive: true },
          select: { id: true },
        });
        customers += 1;
      }

      // The CRM's company record, linked to it.
      let client = await tx.crmClient.findFirst({
        where: { companyId, name: { equals: name, mode: "insensitive" }, archivedAt: null },
        select: { id: true },
      });
      if (!client) {
        client = await tx.crmClient.create({
          data: {
            companyId,
            clientNo: await reserveIdentifier(tx, { companyId, entity: "CRM_CLIENT" }),
            name,
            contactName: contact,
            phone,
            customerId: customer.id,
          },
          select: { id: true },
        });
        clients += 1;
      }

      // The contact, when the row has one: "Contact → First name".
      if (contact) {
        const person = await tx.crmPerson.findFirst({
          where: { companyId, fullName: { equals: contact, mode: "insensitive" }, archivedAt: null },
          select: { id: true },
        });
        if (!person) {
          await tx.crmPerson.create({
            data: {
              companyId,
              personNo: await reserveIdentifier(tx, { companyId, entity: "CRM_PERSON" }),
              firstName: contact,
              fullName: contact,
              phone,
              clientId: client.id,
              sourceType: "IMPORT",
            },
            select: { id: true },
          });
          people += 1;
        }
      }
    }

    if (imported === 0) {
      throw new SetupStepRefusal("The file has no customer rows in it", 400);
    }
    return { imported, customers, clients, people };
  });
}

/* ---------------------------------------------------------------------- *
 * 4 · First deal (SU-CRM-4)
 * ---------------------------------------------------------------------- */

/**
 * Add the first deal (SU-CRM-4): a `CrmDeal` on the workspace's pipeline, at
 * the stage the owner picked (New, by the board's drawing), for the customer
 * named — find-or-create, the same as the import — valued and owned.
 */
export async function addFirstDeal(
  companyId: string,
  payload: {
    title: string;
    customerName: string;
    value?: number | string | null;
    currency?: string | null;
    stageName?: string | null;
    ownerId?: string | null;
  },
): Promise<{
  dealId: string;
  dealNo: string;
  title: string;
  stageId: string;
  stageName: string;
  stagePosition: number;
  value: number | null;
  currency: string;
  status: "OPEN" | "WON" | "LOST";
}> {
  const title = payload.title?.trim() ?? "";
  if (!title) throw new SetupStepRefusal("A deal needs a name", 400);
  const customerName = payload.customerName?.trim() ?? "";
  if (!customerName) throw new SetupStepRefusal("A deal needs a customer", 400);
  const value = payload.value == null || payload.value === "" ? null : money(payload.value);
  const currency = (payload.currency?.trim() || "USD").toUpperCase();

  return prisma.$transaction(async (tx) => {
    const pipeline = await tx.crmPipeline.findFirst({
      where: { companyId, isActive: true },
      orderBy: [{ isDefault: "desc" }, { position: "asc" }],
      select: { id: true },
    });
    if (!pipeline) throw new SetupStepRefusal("There is no pipeline yet — save one first", 409);

    const stage = payload.stageName?.trim()
      ? await tx.crmPipelineStage.findFirst({
          where: {
            companyId,
            pipelineId: pipeline.id,
            name: { equals: payload.stageName.trim(), mode: "insensitive" },
            archivedAt: null,
          },
          select: { id: true, name: true, position: true, status: true },
        })
      : await tx.crmPipelineStage.findFirst({
          where: { companyId, pipelineId: pipeline.id, archivedAt: null },
          orderBy: { position: "asc" },
          select: { id: true, name: true, position: true, status: true },
        });
    if (!stage) throw new SetupStepRefusal("Not a stage this pipeline has", 404);

    // The customer's company record, find-or-create — the import's own write.
    let client = await tx.crmClient.findFirst({
      where: { companyId, name: { equals: customerName, mode: "insensitive" }, archivedAt: null },
      select: { id: true, customerId: true },
    });
    if (!client) {
      const customer =
        (await tx.customer.findFirst({
          where: { companyId, name: { equals: customerName, mode: "insensitive" }, archivedAt: null },
          select: { id: true },
        })) ??
        (await tx.customer.create({ data: { companyId, name: customerName, isActive: true }, select: { id: true } }));
      client = await tx.crmClient.create({
        data: {
          companyId,
          clientNo: await reserveIdentifier(tx, { companyId, entity: "CRM_CLIENT" }),
          name: customerName,
          customerId: customer.id,
        },
        select: { id: true, customerId: true },
      });
    }

    if (payload.ownerId) {
      const owner = await tx.user.findFirst({
        where: { id: payload.ownerId, companyId, isActive: true },
        select: { id: true },
      });
      if (!owner) throw new SetupStepRefusal("Not a person this workspace has", 404);
    }

    const now = new Date();
    const deal = await tx.crmDeal.create({
      data: {
        companyId,
        dealNo: await reserveIdentifier(tx, { companyId, entity: "CRM_DEAL" }),
        title,
        clientId: client.id,
        pipelineId: pipeline.id,
        stageId: stage.id,
        status: stage.status,
        value: value == null ? null : Number(value),
        currency,
        stageEnteredAt: now,
        wonAt: stage.status === "WON" ? now : null,
        lostAt: stage.status === "LOST" ? now : null,
        assignedToId: payload.ownerId ?? null,
        createdById: payload.ownerId ?? null,
      },
      select: { id: true, dealNo: true },
    });

    return {
      dealId: deal.id,
      dealNo: deal.dealNo,
      title,
      stageId: stage.id,
      stageName: stage.name,
      stagePosition: stage.position,
      value: value == null ? null : Number(value),
      currency,
      status: stage.status,
    };
  });
}

/* ---------------------------------------------------------------------- *
 * 2 · First item (SU-General-2)
 * ---------------------------------------------------------------------- */

/**
 * Add the first item (SU-General-2: "Item / Kind PPE / Unit pair / Opening
 * stock / Store Main store"): an `InventoryItem` on the workspace's site, at
 * the store named, with its opening stock counted in.
 */
export async function writeFirstItem(
  companyId: string,
  payload: {
    name: string;
    kind?: string | null;
    unit?: string | null;
    openingStock?: number | string | null;
    store?: string | null;
    siteId?: string | null;
  },
): Promise<{ itemId: string; itemCode: string; name: string; siteId: string }> {
  const name = payload.name?.trim() ?? "";
  if (!name) throw new SetupStepRefusal("An item needs a name", 400);

  return prisma.$transaction(async (tx) => {
    const site = await workspaceSite(tx, companyId, payload.siteId ?? null);
    const store = await siteStore(tx, site.id, payload.store ?? "Main store");
    const code = await freeCode(
      (candidate) =>
        tx.inventoryItem.findFirst({ where: { siteId: site.id, itemCode: candidate }, select: { id: true } }).then(Boolean),
      name,
      "ITEM",
    );
    const item = await tx.inventoryItem.create({
      data: {
        itemCode: code,
        name,
        category: payload.kind?.trim() || "GENERAL",
        unit: payload.unit?.trim() || "each",
        currentStock: quantity(payload.openingStock ?? 0),
        siteId: site.id,
        locationId: store.id,
      },
      select: { id: true, itemCode: true, name: true },
    });
    return { itemId: item.id, itemCode: item.itemCode, name: item.name, siteId: site.id };
  });
}

/* ---------------------------------------------------------------------- *
 * 3 · Business and tax (SU-General-3)
 * ---------------------------------------------------------------------- */

/**
 * The business's own names (SU-General-3): the legal name and the ZIMRA
 * numbers, upserted onto the workspace's `AccountingSettings` — one row per
 * workspace (`companyId @id`-adjacent, `@unique`), so saving twice keeps the
 * first row and updates it.
 */
export async function writeBusinessTax(
  companyId: string,
  payload: { legalName?: string | null; vatNumber?: string | null; taxNumber?: string | null },
): Promise<{ legalName: string | null; vatNumber: string | null; taxNumber: string | null }> {
  const legalName = payload.legalName?.trim() || null;
  const vatNumber = payload.vatNumber?.trim() || null;
  const taxNumber = payload.taxNumber?.trim() || null;
  if (!legalName && !vatNumber && !taxNumber) {
    throw new SetupStepRefusal("Give the legal name or a tax number", 400);
  }

  const settings = await prisma.accountingSettings.upsert({
    where: { companyId },
    update: {
      legalName: legalName ?? undefined,
      vatNumber: vatNumber ?? undefined,
      taxNumber: taxNumber ?? undefined,
    },
    create: { companyId, legalName, vatNumber, taxNumber },
    select: { legalName: true, vatNumber: true, taxNumber: true },
  });
  return settings;
}

/* ---------------------------------------------------------------------- *
 * 4 · First invoice (SU-General-4)
 * ---------------------------------------------------------------------- */

/** One line of the first invoice: the item, how many, and what each costs. */
export type InvoiceLineDraft = { itemName: string; qty: number | string; price: number | string };

/**
 * Invoice the first customer (SU-General-4) — through the books' own core.
 *
 * The invoice is issued by `createSalesInvoice` (`lib/books/create-invoice.ts`),
 * the same path Books' New invoice and the CRM's own invoice action use:
 * numbered at issue from the gapless series, posted on its cost centre,
 * fiscalised where the workspace fiscalises. Setup does not write an invoice
 * any other way.
 *
 * SU-Gaps #11 first: **the period the invoice's date falls in has to be open**
 * — `ensurePeriodForDate` (`lib/accounting/ledger.ts`) finds the OPEN period
 * covering it or opens one, before anything is posted into it.
 */
export async function issueFirstInvoice(
  companyId: string,
  payload: {
    customerName: string;
    date?: string | null;
    lines: InvoiceLineDraft[];
    taxRate?: number | string | null;
    actingUserId?: string | null;
  },
): Promise<{
  invoiceId: string;
  invoiceNumber: string;
  status: string;
  subTotal: number;
  taxTotal: number;
  total: number;
  currency: string;
}> {
  const customerName = payload.customerName?.trim() ?? "";
  if (!customerName) throw new SetupStepRefusal("An invoice needs a customer", 400);

  const invoiceDate = payload.date ? new Date(payload.date) : new Date();
  if (Number.isNaN(invoiceDate.getTime())) {
    throw new SetupStepRefusal("That is not a date an invoice can carry", 400);
  }

  const lines = payload.lines
    .map((line) => ({
      description: line.itemName?.trim() ?? "",
      quantity: quantity(line.qty),
      unitPrice: money(line.price),
    }))
    .filter((line) => line.description && line.quantity.greaterThan(0));
  if (lines.length === 0) {
    throw new SetupStepRefusal("An invoice needs at least one line", 400);
  }

  // SU-Gaps #11: the period the entry falls in, open before anything posts.
  const period = await ensurePeriodForDate(companyId, invoiceDate);
  if (period.status !== "OPEN") {
    throw new SetupStepRefusal("The period this invoice falls in is closed; an accountant reopens it", 409);
  }

  const customer =
    (await prisma.customer.findFirst({
      where: { companyId, name: { equals: customerName, mode: "insensitive" }, archivedAt: null },
      select: { id: true },
    })) ??
    (await prisma.customer.create({
      data: { companyId, name: customerName, isActive: true },
      select: { id: true },
    }));

  // The board's own row: "Tax code VAT 15.5%" — a code at that rate, or none.
  const taxRate = payload.taxRate == null || payload.taxRate === "" ? null : money(payload.taxRate);
  let taxCodeId: string | undefined;
  if (taxRate && taxRate.greaterThan(0)) {
    const rate = Number(taxRate);
    const existing = await prisma.taxCode.findFirst({
      where: { companyId, rate, isActive: true },
      select: { id: true },
    });
    taxCodeId =
      existing?.id ??
      (
        await prisma.taxCode.create({
          data: {
            companyId,
            code: await freeCode(
              (candidate) =>
                prisma.taxCode.findFirst({ where: { companyId, code: candidate }, select: { id: true } }).then(Boolean),
              "VAT",
              "TAX",
            ),
            name: `VAT ${rate}%`,
            rate,
            type: "VAT",
            appliesTo: "SALES",
          },
          select: { id: true },
        })
      ).id;
  }

  // Only a person issues an invoice (`createSalesInvoice`'s own refusal):
  // the acting user is the session's, else the workspace's first.
  const actingUserId =
    payload.actingUserId ??
    (await prisma.user.findFirst({ where: { companyId, isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } }))
      ?.id ?? null;

  const invoice = await createSalesInvoice(
    { companyId, userId: actingUserId },
    {
      customerId: customer.id,
      invoiceDate: invoiceDate.toISOString(),
      issueNow: true,
      lines: lines.map((line) => ({
        description: line.description,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        ...(taxCodeId ? { taxCodeId } : {}),
      })),
    },
  );

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber ?? "",
    status: invoice.status,
    subTotal: invoice.subTotal,
    taxTotal: invoice.taxTotal,
    total: invoice.total,
    currency: invoice.currency,
  };
}