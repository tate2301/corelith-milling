/**
 * The Grandmeal spec's reports over one delivered trip and a production run:
 * sales by rep and agent, the trip's balance, raw material usage, the daily
 * summary (money only for accounting), vouchers, and profit and loss from
 * Books, where the bags sold sit in cost of sales.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/prisma";

import { postTripDelivery } from "../books/trip-sales";
import { setCostTreatment } from "../books/cost-treatment";
import { issueVoucher } from "../customers/vouchers";
import { recordProductionRun } from "../production/runs";
import { recordOpeningStock } from "../stock/counts";
import { makeMill, removeMill } from "../testing/fixture";
import { deliverOnATrip, ongoingOrder } from "../testing/orders";
import { dailySummary, materialUsageRows, profitLossRows, salesLines, tripBalanceRows, voucherRows } from "./grandmeal";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let mill: Awaited<ReturnType<typeof makeMill>>;
const who = () => ({ companyId: mill.companyId, userId: mill.userId });
const today = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const all = { gte: new Date("2026-01-01"), lte: new Date(Date.now() + 86_400_000) };

beforeAll(async () => {
  mill = await makeMill("grandmeal-reports");
  await prisma.product.update({ where: { id: mill.product("MEAL-10") }, data: { standardPrice: 7 } });
  await prisma.millingPackRecipe.update({ where: { packedProductId: mill.product("MEAL-10") }, data: { bulkProductId: mill.product("MAIZE"), kgPerBag: 11, threadPerBag: null, bagProductId: null } });
  await recordOpeningStock(prisma, { ...who(), productId: mill.product("MAIZE"), stockLocationId: mill.location("FG"), quantity: 2000, unitCost: 0.3, lotCode: "M-OLD" });
  await setCostTreatment(prisma, { ...who(), mayCost: true, productId: mill.product("MAIZE"), treatment: "COST_OF_SALES" });
  // 100 bags made from 1,150 kg against a recipe of 1,100.
  await recordProductionRun(prisma, { ...who(), productId: mill.product("MEAL-10"), bags: 100, batchNumber: "GM-R1", producedOn: today(), stockLocationId: mill.location("FG"), actualInputKg: 1150 });
  const customer = await prisma.customer.create({ data: { companyId: mill.companyId, name: "Mazowe Spar" } });
  await issueVoucher(prisma, { ...who(), customerId: customer.id, kind: "PER_BAG", value: 0.5, expiresOn: "2027-01-31", useLimit: 1 });
  const order = await ongoingOrder(prisma, { ...who(), customerId: customer.id, lines: [{ productId: mill.product("MEAL-10"), bags: 40, unitPrice: 7 }] });
  const truck = await prisma.equipment.findFirstOrThrow({ where: { siteId: mill.siteId, equipmentCode: "UD-1" } });
  const trip = await deliverOnATrip(prisma, { ...who(), vehicleId: truck.id, orderIds: [order.id], payment: "CASH" });
  const delivery = await prisma.millingTripDelivery.findFirstOrThrow({ where: { tripId: trip.id } });
  await postTripDelivery(prisma, { ...who(), deliveryId: delivery.id });
});
afterAll(async () => {
  await prisma.millingDelivery.deleteMany({ where: { companyId: mill.companyId } });
  await prisma.salesReceipt.deleteMany({ where: { companyId: mill.companyId } }).catch(() => undefined);
  await prisma.salesInvoiceLine.deleteMany({ where: { invoice: { companyId: mill.companyId } } }).catch(() => undefined);
  await prisma.salesInvoice.deleteMany({ where: { companyId: mill.companyId } }).catch(() => undefined);
  await removeMill(mill.companyId).catch(() => undefined);
});

describe("the Grandmeal reports", () => {
  it("list each bag sold with its rep, customer and money", async () => {
    const rows = await salesLines(prisma, mill.companyId, all);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "Delivery", customer: "Mazowe Spar", rep: "Tendai", bags: 40, gross: 280, net: 280, payment: "Cash" });
  });

  it("balance the trip: 40 loaded, 40 delivered", async () => {
    const rows = await tripBalanceRows(prisma, mill.companyId, all);
    expect(rows[0]).toMatchObject({ loaded: 40, delivered: 40, returned: 0, missing: 0, state: "Balances" });
  });

  it("show the maize used against the recipe", async () => {
    const [row] = await materialUsageRows(prisma, mill.companyId, all);
    expect(row).toMatchObject({ batch: "GM-R1", bags: 100, recipeKg: 1100, actualKg: 1150, varianceKg: 50, kgPerBag: 11.5 });
  });

  it("sum the day, with money only for accounting", async () => {
    const withMoney = await dailySummary(prisma, mill.companyId, today(), true);
    const figure = (rows: typeof withMoney, measure: string) => rows.find((row) => row.measure === measure)?.value;
    expect([figure(withMoney, "Produced"), figure(withMoney, "Despatched on trips"), figure(withMoney, "Sold"), figure(withMoney, "Taken in cash, EcoCash and bank")]).toEqual([100, 40, 40, 280]);
    expect(figure(withMoney, "Mealie meal 10 kg")).toBe(60);
    const without = await dailySummary(prisma, mill.companyId, today(), false);
    expect(without.some((row) => row.section === "Money")).toBe(false);
  });

  it("list vouchers by who issued them", async () => {
    const rows = await voucherRows(prisma, mill.companyId, all);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ customer: "Mazowe Spar", rep: "Tendai", kind: "$0.50 off a bag", uses: "0 of 1", state: "Issued" });
  });

  it("read profit and loss from Books, the bags sold in cost of sales", async () => {
    const rows = await profitLossRows(prisma, mill.companyId, "2026-01-01", today());
    const cost = rows.find((row) => row.id === "cost-total");
    // 40 bags at the bag cost (1,150 kg × 0.30 over 100 bags = 3.45).
    expect(cost?.amount).toBeCloseTo(138, 2);
    expect(rows.find((row) => row.id === "gross")?.amount).toBeCloseTo(Number(rows.find((row) => row.id === "income-total")?.amount) - 138, 2);
  });
});
