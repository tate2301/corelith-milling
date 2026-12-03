import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { prisma } from "@/lib/prisma";

/**
 * The setup steps' quick writes (SU-Retail-1/2): the fields a step asks that
 * the code can store today. The deep forms (the catalogue, the tills, the
 * staff) live on their own surfaces, which the boards' own Route column
 * names; the frame's steps link there.
 *
 * `shop-type` writes `RetailShopProfile.businessType` — the six the board
 * offers are the licence classes the profile drives (a bottle store is
 * LIQUOR: the till asks for the ID check and holds the licence hours; every
 * other kind is GENERAL).
 * `your-shop` writes a `Site` (the shop's name and town) and the receipt
 * footer — a site exists.
 */
const SHOP_TYPES: Record<string, "GENERAL" | "LIQUOR"> = {
  GROCERY: "GENERAL",
  HARDWARE: "GENERAL",
  PHARMACY: "GENERAL",
  CLOTHING: "GENERAL",
  BOTTLE_STORE: "LIQUOR",
  GENERAL_DEALER: "GENERAL",
};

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

    if (step === "shop-type") {
      const picked = typeof body?.businessType === "string" ? body.businessType : "";
      const businessType = SHOP_TYPES[picked];
      if (!businessType) {
        return errorResponse("Not a shop type this workspace runs", 400);
      }
      await prisma.retailShopProfile.upsert({
        where: { companyId },
        update: { businessType, shopKind: picked },
        create: { companyId, businessType, shopKind: picked },
        select: { businessType: true, shopKind: true },
      });
      return successResponse({ step, businessType: picked });
    }

    if (step === "your-shop") {
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      const town = typeof body?.town === "string" ? body.town.trim() : "";
      const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
      const address = typeof body?.address === "string" ? body.address.trim() : "";
      const receiptFooter = typeof body?.receiptFooter === "string" ? body.receiptFooter.trim() : "";
      if (!name) return errorResponse("A shop name is required", 400);
      // SU-Retail-1: "Shop name / Town / Phone / Address" — the first site is
      // the shop's own; a later save updates it rather than growing a second.
      const profile = await prisma.retailShopProfile.findUnique({
        where: { companyId },
        select: { defaultSiteId: true },
      });
      const data = {
        name,
        location: [town, address].filter(Boolean).join(", ") || null,
        phone: phone || null,
      };
      const site = profile?.defaultSiteId
        ? await prisma.site.update({ where: { id: profile.defaultSiteId }, data, select: { id: true } })
        : await prisma.site.create({
            data: {
              ...data,
              code: name.slice(0, 8).toUpperCase().replace(/\W/g, "") || "SHOP",
              companyId,
            },
            select: { id: true },
          });
      // The shop's first site is its own: the profile's default.
      await prisma.retailShopProfile.upsert({
        where: { companyId },
        update: { defaultSiteId: site.id },
        create: { companyId, defaultSiteId: site.id },
        select: { defaultSiteId: true },
      });
      // "Message at the foot of the slip" (SU-Retail-1) — the receipt footer.
      await prisma.retailReceiptSettings.upsert({
        where: { companyId },
        update: { footer: receiptFooter || null },
        create: { companyId, footer: receiptFooter || null },
        select: { companyId: true },
      });
      return successResponse({ step, siteId: site.id });
    }

    return errorResponse("Not a step this setup writes", 400);
  } catch {
    return errorResponse("The step did not save", 500);
  }
}