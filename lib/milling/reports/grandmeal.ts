import type { Prisma, PrismaClient } from "@prisma/client";

import { ledgerAccounts, movements, profitAndLoss } from "@/lib/books/core/ledger";

import { stockOnHand } from "../stock/views";
import { tripBalance } from "../distribution/trip-close";

/**
 * The Grandmeal spec's reports (Audit trail and reports), read from the
 * mill's own records: the daily summary, raw material usage, trip balance,
 * sales by rep, agent, customer, route and product, vouchers, and profit and
 * loss from Books by the cost treatments. Stock on hand, batch trace, the
 * dispatch log, awaiting close and the audit log are their own pages.
 */

type Db = PrismaClient;
type Range = { gte?: Date; lte?: Date } | undefined;
type Row = Record<string, string | number | boolean | null> & { id: string };

const ZONE = "Africa/Harare";
const day = (at: Date | null | undefined) => (at ? at.toLocaleDateString("en-CA", { timeZone: ZONE }) : null);
const n = (value: Prisma.Decimal.Value | null | undefined) => (value === null || value === undefined ? 0 : Number(value));
const money = (value: number) => Math.round(value * 100) / 100;

async function people(db: Db, companyId: string) {
  const rows = await db.user.findMany({ where: { companyId }, select: { id: true, name: true } });
  return (id: string | null | undefined) => (id ? (rows.find((row) => row.id === id)?.name ?? null) : null);
}

const PAYMENT: Record<string, string> = { CASH: "Cash", ECOCASH: "EcoCash", BANK: "Bank", ON_ACCOUNT: "On account", CARD: "Card", MOBILE: "Mobile money" };

/** Every bag sold, line by line: trip deliveries, route sales, office sales and sellers' sales. */
export async function salesLines(db: Db, companyId: string, range: Range): Promise<Row[]> {
  const [deliveries, sales, products, person, routes] = await Promise.all([
    db.millingTripDelivery.findMany({ where: { companyId, status: { in: ["COMPLETE", "CLOSED"] }, completedAt: range }, include: { lines: true, trip: { select: { code: true, salesRepId: true, driverId: true, routeId: true } } }, take: 5000 }),
    db.millingSale.findMany({ where: { companyId, status: "SOLD", soldAt: range }, include: { lines: true, routeTrip: { select: { routeId: true } } }, take: 5000 }),
    db.product.findMany({ where: { companyId }, select: { id: true, name: true } }),
    people(db, companyId),
    db.customerRoute.findMany({ where: { companyId }, select: { id: true, code: true } }),
  ]);
  const orders = await db.millingCustomerOrder.findMany({ where: { id: { in: deliveries.map((row) => row.orderId) } }, select: { id: true, code: true, marketingAgentId: true } });
  const customers = await db.customer.findMany({ where: { companyId, id: { in: [...deliveries.map((row) => row.customerId), ...sales.flatMap((row) => (row.customerId ? [row.customerId] : []))] } }, select: { id: true, name: true } });
  const product = (id: string) => products.find((row) => row.id === id)?.name ?? "";
  const route = (id: string | null | undefined) => (id ? (routes.find((row) => row.id === id)?.code ?? null) : null);
  const customer = (id: string | null | undefined) => (id ? (customers.find((row) => row.id === id)?.name ?? null) : null);
  const rows: Row[] = [];
  for (const delivery of deliveries) {
    const order = orders.find((row) => row.id === delivery.orderId);
    for (const line of delivery.lines) {
      const bags = line.deliveredBags ?? 0;
      if (!bags) continue;
      const gross = n(line.unitPrice) * bags;
      const discount = line.bags ? (n(line.discount) * bags) / line.bags : 0;
      rows.push({
        id: line.id,
        date: day(delivery.completedAt),
        kind: "Delivery",
        code: delivery.trip.code,
        order: order?.code ?? null,
        customer: customer(delivery.customerId) ?? "",
        agent: person(order?.marketingAgentId),
        rep: person(delivery.trip.salesRepId ?? delivery.completedById),
        route: route(delivery.trip.routeId),
        product: product(line.productId),
        bags,
        gross: money(gross),
        discount: money(discount),
        net: money(gross - discount),
        payment: PAYMENT[delivery.payment ?? ""] ?? delivery.payment ?? null,
      });
    }
  }
  const KIND: Record<string, string> = { ROUTE: "Route sale", OFFICE: "Office sale", TRIP: "Seller's sale", GATE: "Gate sale" };
  for (const sale of sales) {
    for (const line of sale.lines) {
      const gross = n(line.unitPrice) * line.bags;
      rows.push({
        id: line.id,
        date: day(sale.soldAt),
        kind: KIND[sale.source] ?? sale.source,
        code: sale.code,
        order: null,
        customer: customer(sale.customerId) ?? sale.customerName ?? "Walk-in",
        agent: null,
        rep: person(sale.soldById),
        route: route(sale.routeTrip?.routeId),
        product: product(line.productId),
        bags: line.bags,
        gross: money(gross),
        discount: money(gross - n(line.amount)),
        net: money(n(line.amount)),
        payment: PAYMENT[sale.payment] ?? sale.payment,
      });
    }
  }
  return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/** Vouchers issued in the period: by whom, to whom, how much was used, and whether each is still good. */
export async function voucherRows(db: Db, companyId: string, range: Range, now: Date = new Date()): Promise<Row[]> {
  const [vouchers, person] = await Promise.all([db.millingVoucher.findMany({ where: { companyId, issuedAt: range }, include: { usesMade: true }, orderBy: { issuedAt: "desc" }, take: 5000 }), people(db, companyId)]);
  const customers = await db.customer.findMany({ where: { companyId, id: { in: vouchers.map((row) => row.customerId) } }, select: { id: true, name: true } });
  const today = day(now)!;
  return vouchers.map((voucher) => {
    const expired = voucher.status === "ACTIVE" && day(voucher.expiresOn)! < today;
    const state = voucher.status === "VOID" ? "Void" : voucher.uses >= voucher.useLimit ? "Used" : expired ? "Expired" : voucher.uses > 0 ? "Part used" : "Issued";
    return {
      id: voucher.id,
      date: day(voucher.issuedAt),
      code: voucher.code,
      customer: customers.find((row) => row.id === voucher.customerId)?.name ?? "",
      rep: person(voucher.issuedById),
      kind: voucher.kind === "PERCENT" ? `${n(voucher.value)}% off` : voucher.kind === "PER_BAG" ? `$${n(voucher.value).toFixed(2)} off a bag` : `$${n(voucher.value).toFixed(2)} off`,
      uses: `${voucher.uses} of ${voucher.useLimit}`,
      taken: money(voucher.usesMade.reduce((sum, use) => sum + n(use.amount), 0)),
      expires: day(voucher.expiresOn),
      state,
    };
  });
}

/** Each trip that left in the period, product by product: loaded against where every bag went. */
export async function tripBalanceRows(db: Db, companyId: string, range: Range): Promise<Row[]> {
  const [trips, products] = await Promise.all([
    db.millingDelivery.findMany({ where: { companyId, dispatchedAt: range }, select: { id: true, code: true, status: true, dispatchedAt: true, vehicleId: true }, orderBy: { dispatchedAt: "desc" }, take: 500 }),
    db.product.findMany({ where: { companyId }, select: { id: true, name: true } }),
  ]);
  const rows: Row[] = [];
  for (const trip of trips) {
    for (const balance of await tripBalance(db, trip.id)) {
      rows.push({
        id: `${trip.id}:${balance.productId}`,
        date: day(trip.dispatchedAt),
        trip: trip.code,
        product: products.find((row) => row.id === balance.productId)?.name ?? "",
        loaded: balance.loaded,
        delivered: balance.delivered,
        routeSales: balance.routeSales,
        returned: balance.returned,
        damaged: balance.damaged,
        missing: balance.missing,
        // Before stores counts back, the bags still on the truck are neither returned nor missing.
        state: ["OUT", "LOADED"].includes(trip.status) ? "On the road" : balance.balances ? "Balances" : "Does not balance",
      });
    }
  }
  return rows;
}

/** Each production run: the recipe's maize against what was used, and the difference. */
export async function materialUsageRows(db: Db, companyId: string, range: Range): Promise<Row[]> {
  const [runs, products, person] = await Promise.all([
    db.millingProductionRun.findMany({ where: { companyId, producedOn: range }, orderBy: { producedOn: "desc" }, take: 5000 }),
    db.product.findMany({ where: { companyId }, select: { id: true, name: true } }),
    people(db, companyId),
  ]);
  return runs.map((run) => {
    const recipe = n(run.recipeInputKg);
    const actual = n(run.actualInputKg);
    return {
      id: run.id,
      date: day(run.producedOn),
      run: run.code,
      batch: run.batchNumber,
      product: products.find((row) => row.id === run.productId)?.name ?? "",
      bags: run.bags,
      recipeKg: recipe,
      actualKg: actual,
      varianceKg: money(actual - recipe),
      variancePct: recipe ? Math.round(((actual - recipe) / recipe) * 1000) / 10 : null,
      kgPerBag: run.bags ? Math.round((actual / run.bags) * 100) / 100 : null,
      by: person(run.recordedById),
    };
  });
}

/** One day: bags made, despatched and sold, money taken, and stock on hand by product now. */
export async function dailySummary(db: Db, companyId: string, on: string, money_: boolean): Promise<Row[]> {
  const start = new Date(`${on}T00:00:00+02:00`);
  const end = new Date(start.getTime() + 86_400_000);
  const range = { gte: start, lt: end };
  const [runs, packs, loaded, sold, deliveries, stock] = await Promise.all([
    db.millingProductionRun.aggregate({ where: { companyId, producedOn: { gte: new Date(`${on}T00:00:00Z`), lte: new Date(`${on}T23:59:59Z`) } }, _sum: { bags: true } }),
    db.millingPackRun.aggregate({ where: { companyId, packedAt: range }, _sum: { bagsPacked: true } }),
    db.millingDeliveryLine.aggregate({ where: { delivery: { companyId, dispatchedAt: range } }, _sum: { bags: true } }),
    salesLines(db, companyId, { gte: start, lte: new Date(end.getTime() - 1) }),
    db.millingTripDelivery.findMany({ where: { companyId, completedAt: range, payment: { not: "ON_ACCOUNT" } }, select: { paidAmount: true } }),
    stockOnHand(db, companyId),
  ]);
  const officeCash = await db.millingSale.aggregate({ where: { companyId, status: "SOLD", soldAt: range, payment: { not: "ON_ACCOUNT" } }, _sum: { totalAmount: true } });
  const rows: Row[] = [
    { id: "made", section: "Bags", measure: "Produced", value: (runs._sum.bags ?? 0) + (packs._sum.bagsPacked ?? 0), unit: "bags" },
    { id: "out", section: "Bags", measure: "Despatched on trips", value: loaded._sum.bags ?? 0, unit: "bags" },
    { id: "sold", section: "Bags", measure: "Sold", value: sold.reduce((sum, row) => sum + Number(row.bags), 0), unit: "bags" },
  ];
  if (money_) {
    rows.push(
      { id: "sales", section: "Money", measure: "Sales, after vouchers", value: money(sold.reduce((sum, row) => sum + Number(row.net), 0)), unit: "USD" },
      { id: "cash", section: "Money", measure: "Taken in cash, EcoCash and bank", value: money(deliveries.reduce((sum, row) => sum + n(row.paidAmount), 0) + n(officeCash._sum.totalAmount)), unit: "USD" },
    );
  }
  for (const product of stock.products.filter((row) => row.unit === "BAG")) {
    const bags = product.lots.reduce((sum, lot) => sum + lot.balances.reduce((inner, balance) => inner + Number(balance.quantity), 0), 0);
    if (bags) rows.push({ id: `stock-${product.id}`, section: "Stock on hand now", measure: product.name, value: bags, unit: "bags" });
  }
  return rows;
}

/** Profit and loss over the period from Books: income, cost of sales (by the cost treatments), gross profit, expenses, net profit. */
export async function profitLossRows(db: Db, companyId: string, from: string | null, to: string): Promise<Row[]> {
  const [accounts, moved] = await Promise.all([ledgerAccounts(db, companyId), movements(db, companyId, { from, to })]);
  const statement = profitAndLoss(accounts, [moved]);
  const rows: Row[] = [];
  for (const section of statement.sections) {
    for (const line of section.lines) rows.push({ id: `${section.key}-${line.accountId}`, section: section.title, line: line.label, amount: line.amounts[0] ?? 0, kind: "line" });
    rows.push({ id: `${section.key}-total`, section: section.title, line: `Total ${section.title.toLowerCase()}`, amount: section.total[0] ?? 0, kind: "total" });
    if (section.key === "cost") rows.push({ id: "gross", section: "Gross profit", line: "Income less cost of sales", amount: statement.gross[0] ?? 0, kind: "total" });
  }
  rows.push({ id: "net", section: "Net profit", line: "Gross profit less expenses", amount: statement.profit[0] ?? 0, kind: "total" });
  return rows;
}
