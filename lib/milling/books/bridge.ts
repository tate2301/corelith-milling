import type { PrismaClient } from "@prisma/client";

import { writePlatformAuditEvent } from "@/lib/audit/platform";
import { BillRefused, createPurchaseBill } from "@/lib/books/bill-create";

import { millRefusal } from "../errors";
import { INTAKE_ENTITY } from "../intake/intake";

/**
 * The mill and Books (DECISIONS.md, D13). The mill drafts; Books decides.
 *
 * - A delivery of maize becomes a draft supplier bill: the tonnes at the
 *   agreed price. Receiving and paying it are Books' own steps, under Books'
 *   own rules (who may approve, VAT on the supplier's fiscal invoice).
 * - What a trip delivers is sold in Books as it is delivered (trip-sales.ts).
 *
 * Each is drafted once; the mill keeps the link and shows it.
 */

const today = () => new Date().toISOString().slice(0, 10);

export async function billIntake(
  db: PrismaClient,
  args: { companyId: string; userId: string; role: string; intakeId: string; pricePerTonne?: number | null },
) {
  const intake = await db.millingIntake.findFirst({ where: { id: args.intakeId, companyId: args.companyId } });
  if (!intake) throw millRefusal("That intake is not in this workspace.");
  if (intake.billId) throw millRefusal(`${intake.code} is already billed.`);
  if (intake.status !== "ACCEPTED") throw millRefusal("Bill a delivery once it is accepted.");
  if (!intake.supplierId) throw millRefusal("This delivery's supplier is not on file; choose one before billing.");
  const price = args.pricePerTonne ?? (intake.pricePerTonne ? Number(intake.pricePerTonne) : null);
  if (!price || price <= 0) throw millRefusal("Enter the price a tonne.");
  const tonnes = Math.round(Number(intake.netKg)) / 1000;
  try {
    const bill = await createPurchaseBill(
      { companyId: args.companyId, userId: args.userId, role: args.role },
      {
        vendorId: intake.supplierId,
        billDate: today(),
        notes: `Maize delivery ${intake.code}${intake.ticketNumber ? `, weighbridge ticket ${intake.ticketNumber}` : ""}${intake.weightStatus === "PROVISIONAL" ? " (weight provisional)" : ""}`,
        receiveNow: false,
        lines: [{ description: `Maize, ${intake.code}${intake.variety ? `, ${intake.variety}` : ""}`, quantity: tonnes, unitPrice: price }],
      },
    );
    await db.millingIntake.update({ where: { id: intake.id }, data: { billId: bill.id, pricePerTonne: price } });
    await writePlatformAuditEvent({ companyId: args.companyId, actorId: args.userId, eventType: "milling.intake.billed", entityType: INTAKE_ENTITY, entityId: intake.id, payload: { billId: bill.id, tonnes, pricePerTonne: price } });
    return { billId: bill.id };
  } catch (error) {
    if (error instanceof BillRefused) throw millRefusal(error.message);
    throw error;
  }
}

