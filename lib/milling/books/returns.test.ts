/**
 * Bags given back after a sale: a credit note in Books at the price billed,
 * the bags back into a store on hold for QC or written off, their cost off
 * cost of sales, and never more back than were sold.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";

import { recordOpeningStock } from "../stock/counts";
import { makeMill, removeMill } from "../testing/fixture";
import { deliverOnATrip, ongoingOrder, ownerActor } from "../testing/orders";
import { returnAfterSale } from "./returns";
import { postTripDelivery } from "./trip-sales";

let mill: Awaited<ReturnType<typeof makeMill>>;
let deliveryId: string;
let invoiceId: string;
const who = () => ({ companyId: mill.companyId, userId: mill.userId });

async function journal(sourceType: string, sourceId: string) {
  const entry = await prisma.journalEntry.findFirst({ where: { companyId: mill.companyId, sourceType: sourceType as never, sourceId }, include: { lines: { include: { account: { select: { code: true } } } } } });
  return entry?.lines.map((line) => `${line.account.code} ${line.debit > 0 ? "Dr" : "Cr"} ${(line.debit || line.credit).toFixed(2)}`).sort() ?? null;
}

beforeAll(async () => {
  mill = await makeMill("sale-returns");
  await recordOpeningStock(prisma, { ...who(), productId: mill.product("MEAL-10"), stockLocationId: mill.location("FG"), quantity: 100, unitCost: 4 });
  const customer = await prisma.customer.create({ data: { companyId: mill.companyId, name: "Mazowe Store" } });
  const order = await ongoingOrder(prisma, { ...who(), customerId: customer.id, lines: [{ productId: mill.product("MEAL-10"), bags: 20, unitPrice: 7 }] });
  const truck = await prisma.equipment.findFirstOrThrow({ where: { siteId: mill.siteId, equipmentCode: "HYU-1" } });
  const trip = await deliverOnATrip(prisma, { ...who(), vehicleId: truck.id, orderIds: [order.id] });
  deliveryId = (await prisma.millingTripDelivery.findFirstOrThrow({ where: { tripId: trip.id } })).id;
  invoiceId = (await postTripDelivery(prisma, { ...who(), deliveryId }))!;
});
afterAll(async () => {
  await prisma.millingSaleReturn.deleteMany({ where: { companyId: mill.companyId } });
  await prisma.creditNoteLine.deleteMany({ where: { note: { companyId: mill.companyId } } });
  await prisma.creditNote.deleteMany({ where: { companyId: mill.companyId } });
  await prisma.salesInvoiceLine.deleteMany({ where: { invoice: { companyId: mill.companyId } } });
  await prisma.salesInvoice.deleteMany({ where: { companyId: mill.companyId } });
  await removeMill(mill.companyId);
});

describe("bags given back after a sale", () => {
  it("the sale's cost went to cost of sales when it was delivered", async () => {
    expect(await journal("STOCK_ISSUE", deliveryId)).toEqual(["1200 Cr 80.00", "5000 Dr 80.00"]);
  });

  it("is accounting's to raise", async () => {
    const rep = { ...ownerActor(who()), role: "USER", groups: ["SALES_REP"] };
    await expect(returnAfterSale(prisma, { actor: rep, sourceType: "DELIVERY", sourceId: deliveryId, reason: "Torn bags", lines: [{ productId: mill.product("MEAL-10"), bags: 1, disposition: "WRITE_OFF" }] })).rejects.toThrow("Only accounting");
  });

  it("credits the invoice, puts bags back on hold, writes the rest off, and reverses their cost", async () => {
    const saved = await returnAfterSale(prisma, {
      actor: ownerActor(who()),
      sourceType: "DELIVERY",
      sourceId: deliveryId,
      reason: "Wet in transit",
      stockLocationId: mill.location("FG"),
      lines: [
        { productId: mill.product("MEAL-10"), bags: 3, disposition: "BACK" },
        { productId: mill.product("MEAL-10"), bags: 2, disposition: "WRITE_OFF" },
      ],
    });
    const note = await prisma.creditNote.findUniqueOrThrow({ where: { id: saved.creditNoteId! } });
    expect([note.status, note.invoiceId]).toEqual(["ISSUED", invoiceId]);
    // Five bags at the $7 billed, tax and all.
    expect(note.total).toBeCloseTo(35, 2);
    const lot = await prisma.millingLot.findUniqueOrThrow({ where: { id: saved.lines.find((line) => line.disposition === "BACK")!.lotId! } });
    expect([lot.status, lot.originType]).toEqual(["HOLD", "RETURN"]);
    expect(await journal("STOCK_RECEIPT", `${saved.id}:back`)).toEqual(["1200 Dr 12.00", "5000 Cr 12.00"]);
    expect(await journal("STOCK_ADJUSTMENT", `${saved.id}:written-off`)).toEqual(["5000 Cr 8.00", "5410 Dr 8.00"]);
  });

  it("never takes back more than was sold", async () => {
    await expect(
      returnAfterSale(prisma, { actor: ownerActor(who()), sourceType: "DELIVERY", sourceId: deliveryId, reason: "More", lines: [{ productId: mill.product("MEAL-10"), bags: 16, disposition: "WRITE_OFF" }] }),
    ).rejects.toThrow("Only 15 bags");
  });
});
