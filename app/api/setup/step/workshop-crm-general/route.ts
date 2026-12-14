import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import {
  addFirstDeal,
  DEFAULT_PIPELINE_STAGES,
  importCustomers,
  inviteSeller,
  issueFirstInvoice,
  InvoiceRefused,
  openFirstJobCard,
  SetupStepRefusal,
  writeBusinessTax,
  writeEquipment,
  writeFirstItem,
  writeGeneralSite,
  writePipeline,
  writeTechnician,
  writeWorkshopSite,
  type EquipmentDraft,
  type PipelineStageDraft,
} from "@/lib/setup/workshop-crm-general-steps";

/**
 * The workshop, sales and general tracks' setup writes (SU-Workshop-2/3/4,
 * SU-CRM-1/2/3/4, SU-General-2/3/4): one route, dispatched on `step`, gated
 * exactly like `/api/setup/step` (a session, and an org admin behind it).
 * The screens in `components/setup/step-screens/{workshop,crm,general}.tsx`
 * are its only callers.
 *
 * The first step of the workshop and general tracks shares one `step` id —
 * `site` — and one payload (`{ name, store }`), so it shares one handler: both
 * write the same site-and-store records and the same read ticks them.
 */
export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;
    if (!isOrgAdminRole(session.user.role)) {
      return errorResponse("Insufficient permissions to change setup", 403);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const step = typeof body?.step === "string" ? body.step : null;
    const companyId = session.user.companyId;

    const str = (value: unknown) => (typeof value === "string" ? value : "");
    const numOr = (value: unknown) => (typeof value === "number" ? value : undefined);

    /* 1 · Site and store (SU-Workshop-1, SU-General-1) — both tracks' own words. */
    if (step === "site") {
      const out = await writeWorkshopSite(companyId, {
        name: str(body?.name),
        store: str(body?.store) || null,
      });
      return successResponse({ step, ...out });
    }

    /* 2 · Equipment (SU-Workshop-2): "What do you repair?" */
    if (step === "equipment") {
      const raw = Array.isArray(body?.items) ? body.items : [];
      const items = raw
        .map((item) => item as Record<string, unknown>)
        .filter((item) => typeof item.name === "string" && item.name.trim() !== "")
        .map((item): EquipmentDraft => ({
          name: item.name as string,
          kind:
            item.kind === "GENERATOR" || item.kind === "OTHER"
              ? (item.kind as "GENERATOR" | "OTHER")
              : "VEHICLE",
          siteId: typeof item.siteId === "string" ? item.siteId : null,
        }));
      if (items.length === 0) return errorResponse("Name at least one thing you repair", 400);
      const out = await writeEquipment(companyId, { items });
      return successResponse({ step, ...out });
    }

    /* 3 · Technicians (SU-Workshop-3): "Who does the repairs?" */
    if (step === "technicians") {
      const name = str(body?.name).trim();
      if (!name) return errorResponse("A name is required", 400);
      const out = await writeTechnician(companyId, {
        name,
        ...(str(body?.position) ? { position: str(body?.position) } : {}),
      });
      return successResponse({ step, ...out });
    }

    /* 4 · First job card (SU-Workshop-4): opened, OPEN, never billed from here. */
    if (step === "first-job") {
      const equipmentId = str(body?.equipmentId);
      if (!equipmentId) return errorResponse("Which equipment?", 400);
      const issue = str(body?.issue).trim();
      if (!issue) return errorResponse("Say what is wrong with it", 400);
      const out = await openFirstJobCard(companyId, {
        equipmentId,
        issue,
        technicianId: str(body?.technicianId) || null,
        priority: str(body?.priority) || null,
      });
      return successResponse({ step, ...out });
    }

    /* 1 · People (SU-CRM-1): "Who sells?" — a user with sales rights. */
    if (step === "people") {
      const name = str(body?.name).trim();
      if (!name) return errorResponse("A name is required", 400);
      const out = await inviteSeller(companyId, {
        name,
        ...(str(body?.email) ? { email: str(body?.email) } : {}),
        ...(str(body?.role) ? { role: str(body?.role) } : {}),
      });
      return successResponse({ step, ...out });
    }

    /* 2 · Pipeline (SU-CRM-2): the board's seven stages, or the owner's own. */
    if (step === "pipeline") {
      const raw = Array.isArray(body?.stages) ? body.stages : undefined;
      const stages = raw
        ?.map((stage) => stage as Record<string, unknown>)
        .filter((stage) => typeof stage.name === "string" && stage.name.trim() !== "")
        .map((stage): PipelineStageDraft => ({
          name: stage.name as string,
          probability: numOr(stage.probability) ?? 0,
          ...(stage.status === "WON" || stage.status === "LOST"
            ? { status: stage.status as "WON" | "LOST" }
            : {}),
          ...(typeof stage.requiresSiteVisit === "boolean" ? { requiresSiteVisit: stage.requiresSiteVisit } : {}),
          ...(typeof stage.requiresQuotation === "boolean" ? { requiresQuotation: stage.requiresQuotation } : {}),
        }));
      const out = await writePipeline(companyId, stages && stages.length > 0 ? { stages } : {});
      return successResponse({
        step,
        ...out,
        ...(stages == null || stages.length === 0 ? { defaults: DEFAULT_PIPELINE_STAGES.length } : {}),
      });
    }

    /* 3 · Customers (SU-CRM-3): the CSV's rows, mapped Name→Company, Contact→First name, Phone→Phone. */
    if (step === "customers") {
      const raw = Array.isArray(body?.rows) ? body.rows : [];
      const rows = raw
        .map((row) => row as Record<string, unknown>)
        .filter((row) => typeof row.name === "string" && row.name.trim() !== "")
        .map((row) => ({
          name: row.name as string,
          contact: typeof row.contact === "string" ? row.contact : null,
          phone: typeof row.phone === "string" ? row.phone : null,
        }));
      if (rows.length === 0) return errorResponse("Choose a file with customers in it", 400);
      const out = await importCustomers(companyId, { rows });
      return successResponse({ step, ...out });
    }

    /* 4 · First deal (SU-CRM-4): added, at the stage the owner picked. */
    if (step === "first-deal") {
      const title = str(body?.title).trim();
      const customerName = str(body?.customerName).trim();
      if (!title || !customerName) return errorResponse("A deal needs a name and a customer", 400);
      const out = await addFirstDeal(companyId, {
        title,
        customerName,
        ...(body?.value !== undefined && body?.value !== null && body?.value !== ""
          ? { value: body.value as number | string }
          : {}),
        ...(str(body?.currency) ? { currency: str(body?.currency) } : {}),
        ...(str(body?.stageName) ? { stageName: str(body?.stageName) } : {}),
        ...(str(body?.ownerId) ? { ownerId: str(body?.ownerId) } : {}),
      });
      return successResponse({ step, ...out });
    }

    /* 2 · First item (SU-General-2): the stock's first line, counted in. */
    if (step === "first-item") {
      const name = str(body?.name).trim();
      if (!name) return errorResponse("An item needs a name", 400);
      const out = await writeFirstItem(companyId, {
        name,
        ...(str(body?.kind) ? { kind: str(body?.kind) } : {}),
        ...(str(body?.unit) ? { unit: str(body?.unit) } : {}),
        ...(str(body?.store) ? { store: str(body?.store) } : {}),
        ...(str(body?.siteId) ? { siteId: str(body?.siteId) } : {}),
        ...(body?.openingStock !== undefined && body?.openingStock !== null && body?.openingStock !== ""
          ? { openingStock: body.openingStock as number | string }
          : {}),
      });
      return successResponse({ step, ...out });
    }

    /* 3 · Business and tax (SU-General-3): upserted onto AccountingSettings. */
    if (step === "business") {
      const out = await writeBusinessTax(companyId, {
        ...(str(body?.legalName) ? { legalName: str(body?.legalName) } : {}),
        ...(str(body?.vatNumber) ? { vatNumber: str(body?.vatNumber) } : {}),
        ...(str(body?.taxNumber) ? { taxNumber: str(body?.taxNumber) } : {}),
      });
      return successResponse({ step, ...out });
    }

    /* 4 · First invoice (SU-General-4): issued through the books' own core. */
    if (step === "first-invoice") {
      const raw = Array.isArray(body?.lines) ? body.lines : [];
      const lines = raw
        .map((line) => line as Record<string, unknown>)
        .filter(
          (line) =>
            typeof line.itemName === "string" &&
            line.itemName.trim() !== "" &&
            line.qty !== undefined &&
            line.price !== undefined,
        )
        .map((line) => ({
          itemName: line.itemName as string,
          qty: line.qty as number | string,
          price: line.price as number | string,
        }));
      if (lines.length === 0) return errorResponse("An invoice needs at least one line", 400);
      const out = await issueFirstInvoice(companyId, {
        customerName: str(body?.customerName),
        ...(str(body?.date) ? { date: str(body?.date) } : {}),
        lines,
        ...(body?.taxRate !== undefined && body?.taxRate !== null && body?.taxRate !== ""
          ? { taxRate: body.taxRate as number | string }
          : {}),
        actingUserId: session.user.id,
      });
      return successResponse({ step, ...out });
    }

    /* SU-General-1 reads the same site-and-store write the workshop's does. */
    if (step === "general-site") {
      const out = await writeGeneralSite(companyId, {
        name: str(body?.name),
        store: str(body?.store) || null,
      });
      return successResponse({ step, ...out });
    }

    return errorResponse("Not a step this setup writes", 400);
  } catch (error) {
    if (error instanceof SetupStepRefusal) {
      return errorResponse(error.message, error.status);
    }
    if (error instanceof InvoiceRefused) {
      return errorResponse(error.message, 400, error.details);
    }
    return errorResponse("The step did not save", 500);
  }
}