/**
 * A quotation for a logged order: priced from the system's prices, one per
 * order, the price kept on the order for the invoice that follows, accepted
 * when the buyer confirms, void when the order is cancelled.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";

import { assignOrderRep, cancelCustomerOrder, logCustomerOrder, markOrderOngoing, type OrderActor } from "../distribution/customer-orders";
import { makeMill, removeMill } from "../testing/fixture";
import { quoteOrder } from "./order-quote";

let mill: Awaited<ReturnType<typeof makeMill>>;
const people: Record<string, OrderActor> = {};
const who = () => ({ companyId: mill.companyId, userId: people.marketing!.userId });

async function person(key: string, groups: string[]) {
  const user = await prisma.user.create({ data: { name: key, email: `${key}-${Date.now()}@x.test`, role: "CLERK", companyId: mill.companyId } });
  for (const groupCode of groups) await prisma.millingGroupMember.create({ data: { companyId: mill.companyId, userId: user.id, groupCode } });
  people[key] = { companyId: mill.companyId, userId: user.id, role: "CLERK", groups };
}
const log = async (lines: Array<{ productId: string; bags: number; unitPrice?: number }>) => {
  const customer = await prisma.customer.create({ data: { companyId: mill.companyId, name: `Buyer ${Math.random().toString(36).slice(2, 7)}` } });
  return logCustomerOrder(prisma, { actor: people.marketing!, customerId: customer.id, lines });
};

beforeAll(async () => {
  mill = await makeMill("order-quote");
  await prisma.product.update({ where: { id: mill.product("MEAL-10") }, data: { standardPrice: 7 } });
  await prisma.product.update({ where: { id: mill.product("MEAL-5") }, data: { standardPrice: 4 } });
  await prisma.product.update({ where: { id: mill.product("BRAN-25") }, data: { standardPrice: 0 } });
  await person("marketing", ["MARKETING"]);
  await person("manager", ["MANAGEMENT"]);
  await person("rep", ["SALES_REP"]);
});
afterAll(async () => {
  await prisma.millingCustomerOrder.updateMany({ where: { companyId: mill.companyId }, data: { quotationId: null } });
  await prisma.salesQuotationLine.deleteMany({ where: { quotation: { companyId: mill.companyId } } });
  await prisma.salesQuotation.deleteMany({ where: { companyId: mill.companyId } });
  await removeMill(mill.companyId).catch(() => undefined);
});

describe("a quotation for a logged order", () => {
  it("prices every line from the system's prices, and adds up to bags times price", async () => {
    const order = await log([{ productId: mill.product("MEAL-10"), bags: 100 }, { productId: mill.product("MEAL-5"), bags: 50 }]);
    const quote = await quoteOrder(prisma, { ...who(), orderId: order.id });
    expect(quote.number).toBeTruthy();
    expect(quote.total).toBe(900); // 100 × 7 + 50 × 4
    expect(quote.pdf).toBe(`/api/milling/customer-orders/${order.id}/quote?download=1`);
    const stored = await prisma.salesQuotation.findUniqueOrThrow({ where: { id: quote.id }, include: { lines: true } });
    expect([stored.status, stored.currency, stored.customerId]).toEqual(["SENT", "USD", order.customerId]);
    expect(stored.lines.map((line) => [line.quantity, Math.round(line.lineTotal * 100) / 100]).sort()).toEqual([[100, 700], [50, 200]].sort());
    // Net and tax add up to the total, whatever tax the workspace charges.
    expect(Math.round((stored.subTotal + stored.taxTotal) * 100) / 100).toBe(900);
    expect(stored.notes).toContain(order.code);
    expect(stored.validUntil!.getTime()).toBeGreaterThan(Date.now() + 13 * 86_400_000);
  });

  it("is made once per order, however often it is asked for", async () => {
    const order = await log([{ productId: mill.product("MEAL-10"), bags: 10 }]);
    const first = await quoteOrder(prisma, { ...who(), orderId: order.id });
    const [again, third] = await Promise.all([quoteOrder(prisma, { ...who(), orderId: order.id }), quoteOrder(prisma, { ...who(), orderId: order.id })]);
    expect([again.id, third.id]).toEqual([first.id, first.id]);
    expect(await prisma.salesQuotation.count({ where: { id: first.id } })).toBe(1);
  });

  it("keeps the quoted price on the order, so a later price change does not move it", async () => {
    const order = await log([{ productId: mill.product("MEAL-10"), bags: 20 }, { productId: mill.product("MEAL-5"), bags: 20, unitPrice: 3.5 }]);
    await quoteOrder(prisma, { ...who(), orderId: order.id });
    await prisma.product.update({ where: { id: mill.product("MEAL-10") }, data: { standardPrice: 9 } });
    const lines = await prisma.millingCustomerOrderLine.findMany({ where: { orderId: order.id } });
    expect(lines.map((line) => [line.productId === mill.product("MEAL-10") ? "10" : "5", Number(line.unitPrice)]).sort()).toEqual([["10", 7], ["5", 3.5]]);
    await prisma.product.update({ where: { id: mill.product("MEAL-10") }, data: { standardPrice: 7 } });
  });

  it("will not quote a bag that has no price, and says which", async () => {
    const order = await log([{ productId: mill.product("BRAN-25"), bags: 10 }]);
    await expect(quoteOrder(prisma, { ...who(), orderId: order.id })).rejects.toThrow("Set a price on Bran 25 kg");
  });

  it("is accepted when the buyer confirms, and void when the order is cancelled", async () => {
    const accepted = await log([{ productId: mill.product("MEAL-10"), bags: 5 }]);
    const voided = await log([{ productId: mill.product("MEAL-10"), bags: 5 }]);
    const a = await quoteOrder(prisma, { ...who(), orderId: accepted.id });
    const v = await quoteOrder(prisma, { ...who(), orderId: voided.id });
    for (const order of [accepted, voided]) await assignOrderRep(prisma, { actor: people.manager!, orderId: order.id, salesRepId: people.rep!.userId });
    await markOrderOngoing(prisma, { actor: people.rep!, orderId: accepted.id });
    await cancelCustomerOrder(prisma, { actor: people.rep!, orderId: voided.id, reason: "Buyer changed their mind" });
    expect((await prisma.salesQuotation.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("ACCEPTED");
    expect((await prisma.salesQuotation.findUniqueOrThrow({ where: { id: v.id } })).status).toBe("VOIDED");
    await expect(quoteOrder(prisma, { ...who(), orderId: voided.id })).resolves.toMatchObject({ id: v.id });
  });
});
