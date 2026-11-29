import type { ListSpec, ReportDefinition } from "@/lib/reports/types";

import { LIST_BASE, mill } from "./shared";

/**
 * Accounting's Awaiting close (Grandmeal spec, Stage 6): completed deliveries
 * and route sales whose money is not confirmed yet, oldest first, with the
 * amount due, the voucher taken off, what the rep recorded and what is open.
 */
const awaiting: ListSpec = {
  noun: "sales",
  read: mill("money.view"),
  search: { placeholder: "Search", keys: ["code", "customer", "rep"] },
  tabs: [
    { key: "all", label: "All", where: [], empty: "Nothing is waiting: every delivery and route sale is closed." },
    { key: "open", label: "Money open", where: [{ column: "openKey", op: "is", value: ["OPEN"] }] },
  ],
  filters: [{ key: "rep", label: "Rep", type: "choice", any: "Any", primary: true, optionsFromLoader: true, column: "rep" }],
  sorts: [{ key: "oldest", label: "Oldest first", rules: [{ column: "age", dir: "desc" }] }],
  groups: ["rep", "kindWord", "ageBand"],
  columns: [
    { key: "code", label: "Trip or sale", kind: "code", cell: "ref", width: "140px", align: "start", priority: 1 },
    { key: "kindWord", label: "What", kind: "text", cell: "muted", width: "110px", align: "start", priority: 3 },
    { key: "customer", label: "Customer", kind: "text", cell: "text", width: "minmax(180px,1.4fr)", align: "start", priority: 1 },
    { key: "rep", label: "Rep", kind: "text", cell: "text", width: "130px", align: "start", priority: 2 },
    { key: "due", label: "Due", kind: "money", cell: "money", currency: "USD", total: "sum", width: "110px", align: "end", priority: 1 },
    { key: "voucher", label: "Voucher", kind: "money", cell: "money", currency: "USD", total: "sum", width: "100px", align: "end", priority: 3 },
    { key: "paid", label: "Rep took", kind: "money", cell: "money", currency: "USD", total: "sum", width: "110px", align: "end", priority: 2 },
    { key: "paymentWord", label: "How", kind: "text", cell: "muted", width: "100px", align: "start", priority: 3 },
    { key: "open", label: "Open", kind: "money", cell: "money", currency: "USD", total: "sum", width: "110px", align: "end", priority: 1 },
    { key: "age", label: "Days", kind: "number", cell: "num", width: "80px", align: "end", priority: 2 },
    { key: "books", label: "In Books", kind: "status", cell: "dot", tones: { Yes: "ok", No: "bad" }, width: "100px", align: "start", priority: 3 },
  ],
  rowHref: "/milling/close-out?sheet=mill-trip-confirm&id={id}",
  rowMenu: [
    { key: "confirm", label: "Confirm the money", requires: mill("order.close"), do: { sheet: "mill-trip-confirm" } },
    { key: "return", label: "Take bags back", requires: mill("order.close"), do: { sheet: "mill-sale-return" } },
  ],
  bulk: [{ key: "export" }],
  card: { title: "customer", badge: "kindWord", figure: "open", meta: "{code} · {rep}", metaMono: ["code"] },
  empty: { icon: "Receipt", title: "Nothing to close", line: "Completed deliveries and route sales wait here until the money is confirmed." },
};

/**
 * Shortfalls and returns (Grandmeal spec, Stage 5): every delivery handed
 * over short, every batch back from a trip, damaged or missing, with the
 * trip, customer and rep, before anything closes.
 */
const shortfalls: ListSpec = {
  noun: "shortfalls",
  read: mill("money.view"),
  search: { placeholder: "Search", keys: ["trip", "customer", "rep", "product", "batch"] },
  tabs: [
    { key: "open", label: "To settle", where: [{ column: "settledKey", op: "is", value: ["OPEN"] }], empty: "Nothing is waiting to be settled." },
    { key: "all", label: "All", where: [] },
  ],
  filters: [{ key: "kind", label: "What", type: "choice", any: "Any", primary: true, options: [{ value: "Short delivery", label: "Short delivery" }, { value: "Returned", label: "Returned" }, { value: "Damaged", label: "Damaged" }, { value: "Missing", label: "Missing" }], column: "kind" }],
  sorts: [{ key: "newest", label: "Newest first", rules: [{ column: "date", dir: "desc" }] }],
  groups: ["kind", "trip", "rep"],
  columns: [
    { key: "trip", label: "Trip", kind: "code", cell: "ref", width: "140px", align: "start", priority: 1 },
    { key: "kind", label: "What", kind: "status", cell: "state", tones: { "Short delivery": "warn", Returned: "info", Damaged: "bad", Missing: "bad" }, width: "140px", align: "start", priority: 1 },
    { key: "customer", label: "Customer", kind: "text", cell: "text", width: "minmax(160px,1.2fr)", align: "start", priority: 2 },
    { key: "product", label: "Product", kind: "text", cell: "text", width: "minmax(140px,1fr)", align: "start", priority: 2 },
    { key: "batch", label: "Batch", kind: "code", cell: "mono", width: "120px", align: "start", priority: 3 },
    { key: "bags", label: "Bags", kind: "number", cell: "num", total: "sum", width: "80px", align: "end", priority: 1 },
    { key: "rep", label: "Rep", kind: "text", cell: "text", width: "130px", align: "start", priority: 3 },
    { key: "driver", label: "Driver", kind: "text", cell: "text", width: "130px", align: "start", priority: 3 },
    { key: "settled", label: "Settled", kind: "text", cell: "muted", width: "minmax(140px,1fr)", align: "start", priority: 2 },
    { key: "date", label: "Date", kind: "date", cell: "date", dayFormat: "medium", width: "120px", align: "end", priority: 3 },
  ],
  rowHref: "/milling/deliveries/{tripId}",
  rowMenu: [{ key: "settle", label: "Settle missing bags", requires: mill("order.close"), when: [{ column: "kind", op: "is", value: ["Missing"] }, { column: "settledKey", op: "is", value: ["OPEN"] }], do: { href: "/milling/deliveries/{tripId}?sheet=mill-trip-settle&id={tripId}" } }],
  bulk: [{ key: "export" }],
  card: { title: "customer", badge: "kind", figure: "bags", meta: "{trip} · {product}", metaMono: ["trip"] },
  empty: { icon: "Truck", title: "No shortfalls", line: "Short deliveries, returns, damaged and missing bags from trips are listed here." },
};

export const AWAITING_CLOSE_LIST: ReportDefinition = { ...LIST_BASE, key: "milling-awaiting-close", title: "Awaiting close", href: "/milling/close-out", params: [], columns: awaiting.columns, defaults: { sort: [{ column: "age", dir: "desc" }] }, list: awaiting };
export const SHORTFALLS_LIST: ReportDefinition = { ...LIST_BASE, key: "milling-shortfalls", title: "Shortfalls and returns", href: "/milling/close-out/shortfalls", params: [], columns: shortfalls.columns, defaults: { sort: [{ column: "date", dir: "desc" }] }, list: shortfalls };
