import type { PrismaClient } from "@prisma/client";

import { can, millAccessFor } from "../access/groups";
import { awaitingClose } from "./awaiting-close";
import type { OrderActor } from "./customer-orders";

/**
 * The two ends of selling (Grandmeal spec, Stage 2).
 *
 * Marketing goes out and finds buyers, and logs each with what they want.
 * Its board is its own work only: the buyers it brought in, its orders and
 * how far each has got. No money.
 *
 * The sales desk is the accountant's and the managers': every logged order
 * waiting for a rep, the ones a rep has not confirmed yet, those confirmed and
 * waiting for a trip, and each rep's load, so the next order goes to the rep
 * who can take it. Money waiting to close shows for accounting only.
 */

type Db = PrismaClient;
const bagsOf = (lines: Array<{ bags: number }>) => lines.reduce((sum, line) => sum + line.bags, 0);
const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

async function names(db: Db, ids: Array<string | null | undefined>) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const users = wanted.length ? await db.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } }) : [];
  return (id: string | null | undefined) => users.find((user) => user.id === id)?.name ?? null;
}

async function customersOf(db: Db, ids: string[]) {
  const rows = ids.length ? await db.customer.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, phone: true } }) : [];
  return (id: string) => rows.find((row) => row.id === id);
}

export type DeskOrder = { quotation: { number: string; pdf: string } | null; id: string; code: string; customer: string; phone: string | null; bags: number; status: string; rep: string | null; driver: string | null; agent: string | null; loggedAt: string; wantedBy: string | null };

async function rowsOf(db: Db, orders: Array<{ quotationId: string | null; id: string; code: string; customerId: string; status: string; salesRepId: string | null; driverId: string | null; marketingAgentId: string | null; createdAt: Date; requiredDate: Date | null; lines: Array<{ bags: number }> }>): Promise<DeskOrder[]> {
  const [person, customer, quotes] = await Promise.all([
    names(db, orders.flatMap((order) => [order.salesRepId, order.driverId, order.marketingAgentId])),
    customersOf(db, orders.map((order) => order.customerId)),
    db.salesQuotation.findMany({ where: { id: { in: orders.flatMap((order) => (order.quotationId ? [order.quotationId] : [])) } }, select: { id: true, quotationNumber: true } }),
  ]);
  return orders.map((order) => ({
    quotation: order.quotationId && quotes.some((row) => row.id === order.quotationId) ? { number: quotes.find((row) => row.id === order.quotationId)!.quotationNumber, pdf: `/api/milling/customer-orders/${order.id}/quote?download=1` } : null,
    id: order.id,
    code: order.code,
    customer: customer(order.customerId)?.name ?? "",
    phone: customer(order.customerId)?.phone ?? null,
    bags: bagsOf(order.lines),
    status: order.status,
    rep: person(order.salesRepId),
    driver: person(order.driverId),
    agent: person(order.marketingAgentId),
    loggedAt: order.createdAt.toISOString(),
    wantedBy: order.requiredDate ? order.requiredDate.toISOString().slice(0, 10) : null,
  }));
}

/** Marketing's own board: the buyers it brought in and how its orders are going. */
export async function marketingBoard(db: Db, actor: OrderActor, now: Date = new Date()) {
  const mine = { companyId: actor.companyId, marketingAgentId: actor.userId };
  const [orders, monthOrders] = await Promise.all([
    db.millingCustomerOrder.findMany({ where: mine, include: { lines: { select: { bags: true } } }, orderBy: { createdAt: "desc" }, take: 200 }),
    db.millingCustomerOrder.findMany({ where: { ...mine, createdAt: { gte: monthStart(now) }, status: { not: "CANCELLED" } }, select: { customerId: true, lines: { select: { bags: true } } } }),
  ]);
  const count = (status: string) => orders.filter((order) => order.status === status).length;
  const buyers = new Map<string, { id: string; orders: number; bags: number; last: Date }>();
  for (const order of orders.filter((row) => row.status !== "CANCELLED")) {
    const row = buyers.get(order.customerId) ?? { id: order.customerId, orders: 0, bags: 0, last: order.createdAt };
    row.orders += 1;
    row.bags += bagsOf(order.lines);
    if (order.createdAt > row.last) row.last = order.createdAt;
    buyers.set(order.customerId, row);
  }
  const customer = await customersOf(db, [...buyers.keys()]);
  return {
    figures: {
      buyersThisMonth: new Set(monthOrders.map((order) => order.customerId)).size,
      bagsThisMonth: monthOrders.reduce((sum, order) => sum + bagsOf(order.lines), 0),
      waitingForRep: orders.filter((order) => order.status === "PENDING" && !order.salesRepId).length,
      withRep: orders.filter((order) => (order.status === "PENDING" && order.salesRepId) || order.status === "ONGOING").length,
      sold: count("COMPLETE") + count("CLOSED"),
    },
    // Marketing's own orders: whose they are goes without saying.
    orders: (await rowsOf(db, orders.slice(0, 30))).map((row) => ({ ...row, agent: null })),
    buyers: [...buyers.values()]
      .sort((a, b) => b.last.getTime() - a.last.getTime())
      .slice(0, 30)
      .map((row) => ({ id: row.id, name: customer(row.id)?.name ?? "", phone: customer(row.id)?.phone ?? null, orders: row.orders, bags: row.bags, last: row.last.toISOString() })),
  };
}

/** The sales desk: logged orders to assign, those a rep has not confirmed, those waiting for a trip, and each rep's load. */
export async function salesDesk(db: Db, actor: OrderActor) {
  const money = can(millAccessFor(actor.role, actor.groups), "money.view");
  const where = { companyId: actor.companyId };
  const [toAssign, unconfirmed, waitingTrip, reps] = await Promise.all([
    db.millingCustomerOrder.findMany({ where: { ...where, status: "PENDING", salesRepId: null }, include: { lines: { select: { bags: true } } }, orderBy: { createdAt: "asc" }, take: 100 }),
    db.millingCustomerOrder.findMany({ where: { ...where, status: "PENDING", salesRepId: { not: null } }, include: { lines: { select: { bags: true } } }, orderBy: { assignedAt: "asc" }, take: 100 }),
    db.millingCustomerOrder.findMany({ where: { ...where, status: "ONGOING" }, include: { lines: { select: { bags: true } } }, orderBy: { ongoingAt: "asc" }, take: 200 }),
    db.millingGroupMember.findMany({ where: { ...where, groupCode: "SALES_REP" }, select: { userId: true } }),
  ]);
  // Confirmed and on no trip yet (a delivery waiting to go, or none at all).
  const onTrips = await db.millingTripDelivery.findMany({ where: { orderId: { in: waitingTrip.map((order) => order.id) }, status: "ASSIGNED" }, select: { orderId: true } });
  const waiting = waitingTrip.filter((order) => !onTrips.some((row) => row.orderId === order.id)).slice(0, 100);
  const open = await db.millingCustomerOrder.findMany({ where: { ...where, status: { in: ["PENDING", "ONGOING"] }, salesRepId: { in: reps.map((row) => row.userId) } }, select: { salesRepId: true, lines: { select: { bags: true } } } });
  const person = await names(db, reps.map((row) => row.userId));
  const closing = money ? await awaitingClose(db, actor.companyId) : [];
  return {
    money,
    figures: {
      toAssign: toAssign.length,
      unconfirmed: unconfirmed.length,
      waitingTrip: waiting.length,
      ...(money ? { awaitingClose: closing.length, openToClose: Math.round(closing.reduce((sum, row) => sum + row.open, 0) * 100) / 100 } : {}),
    },
    toAssign: await rowsOf(db, toAssign),
    unconfirmed: await rowsOf(db, unconfirmed),
    waitingTrip: await rowsOf(db, waiting),
    reps: reps
      .map((row) => {
        const theirs = open.filter((order) => order.salesRepId === row.userId);
        return { id: row.userId, name: person(row.userId) ?? "", orders: theirs.length, bags: theirs.reduce((sum, order) => sum + bagsOf(order.lines), 0) };
      })
      .sort((a, b) => a.orders - b.orders || a.name.localeCompare(b.name)),
  };
}
