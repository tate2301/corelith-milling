import { millRoute } from "@/lib/milling/api";
import { liveVoucherOf } from "@/lib/milling/customers/vouchers";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { repBoard } from "@/lib/milling/distribution/trip-route";
import { prisma } from "@/lib/prisma";

/** The rep's terminal: their own trip only, its stops, spares and customers, and each customer's live voucher. */
export const GET = millRoute("order.work", async (context) => {
  const board = await repBoard(prisma, orderActor(context));
  if (!board.trip) return board;
  const ids = [...new Set([...board.customers!.map((customer) => customer.id), ...board.stops!.map((stop) => stop.customerId)])];
  const vouchers = await Promise.all(ids.map(async (id) => [id, await liveVoucherOf(prisma, context.companyId, id)] as const));
  return {
    ...board,
    vouchers: Object.fromEntries(vouchers.filter(([, voucher]) => voucher).map(([id, voucher]) => [id, { id: voucher!.id, code: voucher!.code, kind: voucher!.kind, value: Number(voucher!.value) }])),
  };
});
