import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { tillPinDenial } from "@/lib/retail/till-pin";
import { ringTestSale, writeStaffPin, writeStarterProducts, writeTill } from "@/lib/setup/retail-steps";

/**
 * The retail track's deep writes (SU-Retail-2/3/4/5): the products, tills,
 * staff and test sale the quick forms could not store. The steps' own reads
 * stay in `lib/setup/tracks.ts`; every write here belongs to one step and
 * answers its done-when (rule 05) — a priced product, a paired till, a
 * cashier's PIN, a test sale that stays out of the books (rule 06).
 *
 * Gated like `/api/setup/step`: a session, and an org admin behind it.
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

    /* 3 · Products and prices (SU-Retail-2): the starter catalogue or an import. */
    if (step === "products") {
      const raw = Array.isArray(body?.items) ? body.items : [];
      const items = raw
        .map((item) => item as Record<string, unknown>)
        .filter((item) => typeof item.name === "string" && item.name.trim() !== "")
        .map((item) => ({
          name: item.name as string,
          barcode: typeof item.barcode === "string" ? item.barcode : null,
          unit: typeof item.unit === "string" ? item.unit : null,
          price:
            typeof item.price === "number" || typeof item.price === "string" ? (item.price as number | string) : null,
        }));
      if (items.length === 0) return errorResponse("Choose at least one product to add", 400);
      const out = await writeStarterProducts(companyId, { items, replace: body?.replace === true });
      return successResponse({ step, ...out });
    }

    /* 4 · Tills and payments (SU-Retail-3): the register, paired, and its methods. */
    if (step === "tills") {
      const name = typeof body?.name === "string" ? body.name : "";
      if (!name.trim()) return errorResponse("A till name is required", 400);
      const raw = (body?.methods && typeof body.methods === "object" ? body.methods : {}) as Record<string, unknown>;
      const chosen = (value: unknown) => (typeof value === "boolean" ? value : undefined);
      const out = await writeTill(companyId, {
        name,
        siteId: typeof body?.siteId === "string" ? body.siteId : null,
        pairedById: session.user.id,
        methods: {
          cashUsd: chosen(raw.cashUsd),
          cashZig: chosen(raw.cashZig),
          card: chosen(raw.card),
          ecocash: chosen(raw.ecocash),
          ecocashMerchantCode: typeof raw.ecocashMerchantCode === "string" ? raw.ecocashMerchantCode : null,
        },
      });
      return successResponse({ step, ...out });
    }

    /* 5 · Staff and PINs (SU-Retail-4): a person, and their four digits. */
    if (step === "staff") {
      const person = (body?.person && typeof body.person === "object" ? body.person : {}) as Record<string, unknown>;
      const name = typeof person.name === "string" ? person.name.trim() : "";
      const pin = typeof body?.pin === "string" ? body.pin : "";
      if (!name) return errorResponse("A name is required", 400);
      const denial = tillPinDenial(pin);
      if (denial) return errorResponse(denial, 400);
      const out = await writeStaffPin(companyId, {
        person: {
          name,
          email: typeof person.email === "string" ? person.email : null,
          role: typeof person.role === "string" ? person.role : null,
        },
        pin,
        issuedById: session.user.id,
      });
      return successResponse({ step, ...out });
    }

    /* 6 · A test sale (SU-Retail-4/5, rule 06): rung, and never posted. */
    if (step === "test-sale") {
      const raw = Array.isArray(body?.lines) ? body.lines : [];
      const lines = raw
        .map((line) => line as Record<string, unknown>)
        .filter((line) => typeof line.productId === "string")
        .map((line) => ({
          productId: line.productId as string,
          quantity: typeof line.quantity === "number" || typeof line.quantity === "string" ? (line.quantity as number | string) : 0,
        }));
      const cashGiven =
        typeof body?.cashGiven === "number" || typeof body?.cashGiven === "string"
          ? (body.cashGiven as number | string)
          : null;
      const out = await ringTestSale(companyId, { lines, cashGiven });
      // Prisma Decimal values travel as JSON numbers.
      return successResponse({
        step,
        saleId: out.saleId,
        saleNo: out.saleNo,
        total: Number(out.total),
        change: Number(out.change),
      });
    }

    return errorResponse("Not a step this setup writes", 400);
  } catch {
    return errorResponse("The step did not save", 500);
  }
}