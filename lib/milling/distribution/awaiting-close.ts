import type { PrismaClient } from "@prisma/client";

import { openOn } from "../books/trip-sales";

/**
 * Accounting's Awaiting close (Grandmeal spec, Stage 6): completed deliveries
 * and route sales whose money is not yet confirmed, with the amount due, the
 * voucher taken off, what the rep recorded, what is still open in Books and
 * how old it is.
 */
export async function awaitingClose(db: PrismaClient, companyId: string, asOf: Date = new Date()) {
  const [deliveries, sales] = await Promise.all([
    db.millingTripDelivery.findMany({ where: { companyId, status: "COMPLETE" }, include: { trip: { select: { id: true, code: true, salesRepId: true } } }, orderBy: { completedAt: "asc" } }),
    db.millingSale.findMany({ where: { companyId, source: "ROUTE", status: "SOLD" }, include: { routeTrip: { select: { id: true, code: true, salesRepId: true } } }, orderBy: { soldAt: "asc" } }),
  ]);
  const customers = await db.customer.findMany({ where: { id: { in: [...deliveries.map((row) => row.customerId), ...sales.map((row) => row.customerId).filter((id): id is string => Boolean(id))] } }, select: { id: true, name: true } });
  const reps = await db.user.findMany({ where: { id: { in: [...deliveries.map((row) => row.trip.salesRepId), ...sales.map((row) => row.routeTrip?.salesRepId)].filter((id): id is string => Boolean(id)) } }, select: { id: true, name: true } });
  const days = (at: Date | null) => (at ? Math.max(0, Math.floor((asOf.getTime() - at.getTime()) / 86_400_000)) : 0);
  const rows = [];
  for (const row of deliveries) {
    const due = Number(row.amountDue ?? 0);
    const open = row.invoiceId ? await openOn(db, row.invoiceId) : due;
    rows.push({
      id: row.id,
      kind: "delivery" as const,
      code: row.trip.code,
      tripId: row.trip.id,
      customer: customers.find((customer) => customer.id === row.customerId)?.name ?? "",
      rep: reps.find((rep) => rep.id === row.trip.salesRepId)?.name ?? null,
      due,
      voucher: Number(row.discount ?? 0),
      paid: Number(row.paidAmount ?? 0),
      payment: row.payment,
      open,
      inBooks: Boolean(row.invoiceId),
      age: days(row.completedAt),
    });
  }
  for (const row of sales) {
    const due = Number(row.totalAmount);
    const open = row.invoiceId ? await openOn(db, row.invoiceId) : due;
    if (row.invoiceId && open <= 0.005) continue;
    rows.push({
      id: row.id,
      kind: "sale" as const,
      code: row.code,
      tripId: row.routeTrip?.id ?? null,
      customer: customers.find((customer) => customer.id === row.customerId)?.name ?? row.customerName ?? "Walk-in",
      rep: reps.find((rep) => rep.id === row.routeTrip?.salesRepId)?.name ?? null,
      due,
      voucher: Number(row.discountAmount),
      paid: row.payment === "ON_ACCOUNT" ? 0 : due,
      payment: row.payment,
      open,
      inBooks: Boolean(row.invoiceId),
      age: days(row.soldAt),
    });
  }
  return rows;
}
