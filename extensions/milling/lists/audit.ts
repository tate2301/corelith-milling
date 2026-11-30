import type { ListSpec, ReportDefinition } from "@/lib/reports/types";

import { LIST_BASE, mill } from "./shared";

/**
 * The audit log (Grandmeal spec, Audit trail): every recorded change at the
 * mill and in Books, newest first: who, when, what and on which record, with
 * its details. Append-only: nothing here can be changed or removed, and each
 * event is chained to the one before it. Owner, accounting and the outside
 * accountant only. Each event names the device it was made on, by its
 * browser and the first characters of its visitor id, and flags a device new
 * to that person.
 */
const audit: ListSpec = {
  noun: "events",
  read: mill("audit.read"),
  search: { placeholder: "Search the log", keys: ["what", "who", "record", "details", "device"] },
  tabs: [
    { key: "all", label: "All", where: [], empty: "Nothing recorded yet." },
    { key: "money", label: "Money", where: [{ column: "areaKey", op: "is", value: ["MONEY"] }] },
    { key: "stock", label: "Stock", where: [{ column: "areaKey", op: "is", value: ["STOCK"] }] },
    { key: "sales", label: "Sales and trips", where: [{ column: "areaKey", op: "is", value: ["SALES"] }] },
  ],
  filters: [
    { key: "date", label: "Date", type: "period", any: "Any time", column: "date", primary: true, default: "7d" },
    { key: "who", label: "Who", type: "choice", any: "Anyone", primary: true, optionsFromLoader: true, column: "who" },
    { key: "device", label: "Device", type: "choice", any: "Any device", optionsFromLoader: true, column: "device" },
  ],
  sorts: [{ key: "newest", label: "Newest first", rules: [{ column: "at", dir: "desc" }] }],
  groups: ["who", "area", "record", "device"],
  columns: [
    { key: "when", label: "When", kind: "text", cell: "mono", width: "130px", align: "start", priority: 1 },
    { key: "who", label: "Who", kind: "text", cell: "text", width: "150px", align: "start", priority: 1 },
    { key: "what", label: "What", kind: "text", cell: "text", strong: true, width: "minmax(180px,1.2fr)", align: "start", priority: 1 },
    { key: "record", label: "Record", kind: "text", cell: "muted", width: "150px", align: "start", priority: 2 },
    { key: "details", label: "Details", kind: "text", cell: "muted", width: "minmax(200px,2fr)", align: "start", priority: 2 },
    { key: "device", label: "Device", kind: "text", cell: "muted", width: "minmax(170px,1fr)", align: "start", priority: 2 },
    { key: "deviceNew", label: "New device", kind: "status", cell: "state", tones: { "New device": "warn" }, empty: "dash", width: "120px", align: "start", priority: 3 },
    { key: "ip", label: "Address", kind: "code", cell: "mono", hidden: true, empty: "dash", width: "140px", align: "start", priority: 3 },
    { key: "area", label: "Area", kind: "text", cell: "muted", hidden: true, width: "110px", align: "start", priority: 3 },
    { key: "date", label: "Day", kind: "date", cell: "date", hidden: true, width: "120px", align: "end", priority: 3 },
    { key: "at", label: "At", kind: "date", cell: "date", hidden: true, width: "150px", align: "end", priority: 3 },
  ],
  rowHref: "{href}",
  bulk: [{ key: "export" }],
  card: { title: "what", badge: "area", figure: "when", meta: "{who} · {record}", meta2: "{device}" },
  empty: { icon: "Receipt", title: "Nothing recorded yet", line: "Every change at the mill and in Books is written here as it happens, and can never be changed." },
};

export const AUDIT_LIST: ReportDefinition = { ...LIST_BASE, key: "milling-audit", title: "Audit log", href: "/milling/audit", params: [], columns: audit.columns, defaults: { sort: [{ column: "at", dir: "desc" }] }, list: audit };
