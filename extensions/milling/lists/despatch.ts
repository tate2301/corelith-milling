import type { ListSpec, ReportDefinition } from "@/lib/reports/types";

import { LIST_BASE, mill, MILL_VIEW } from "./shared";

/**
 * Despatch › Trips (Grandmeal spec, Stage 3): each truck leaving the factory
 * with its route, driver, rep, stops and load. Planned → Loaded → Out →
 * Returned → Balanced → Closed. A driver or rep sees their own.
 */
const despatches: ListSpec = {
  noun: "trips",
  read: MILL_VIEW,
  search: { placeholder: "Search trips", keys: ["code", "customers", "vehicle", "driver", "rep", "route"] },
  tabs: [
    { key: "planned", label: "Planned", where: [{ column: "stateKey", op: "is", value: ["PLANNED", "LOADED"] }], empty: "No trip is being planned or loaded." },
    { key: "out", label: "Out", where: [{ column: "stateKey", op: "is", value: ["OUT"] }], empty: "No truck is out." },
    { key: "back", label: "Back", where: [{ column: "stateKey", op: "is", value: ["RETURNED", "BALANCED"] }], empty: "Nothing is waiting to be counted or closed." },
    { key: "closed", label: "Closed", where: [{ column: "stateKey", op: "is", value: ["CLOSED", "CANCELLED"] }] },
    { key: "all", label: "All", where: [] },
  ],
  filters: [
    { key: "date", label: "Dispatch", type: "period", any: "Any time", column: "date", primary: true, default: "any" },
    { key: "customer", label: "Customer", type: "choice", any: "Any", primary: true, optionsFromLoader: true, column: "firstCustomer" },
    { key: "vehicle", label: "Truck", type: "choice", any: "Any", optionsFromLoader: true, column: "vehicle" },
  ],
  sorts: [{ key: "newest", label: "Newest first", rules: [{ column: "createdAt", dir: "desc" }] }],
  groups: ["state", "vehicle", "route", "rep", "driver"],
  columns: [
    { key: "code", label: "Trip", kind: "code", cell: "ref", width: "140px", align: "start", priority: 1 },
    { key: "route", label: "Route", kind: "code", cell: "mono", width: "100px", align: "start", priority: 2 },
    { key: "customers", label: "Customers", kind: "text", cell: "text", width: "minmax(220px,1.6fr)", align: "start", priority: 1 },
    { key: "state", label: "State", kind: "status", cell: "state", tones: { Planned: "pending", Loaded: "info", Out: "info", Returned: "warn", Balanced: "warn", Closed: "ok", Cancelled: "hollow" }, width: "110px", align: "start", priority: 1 },
    { key: "vehicle", label: "Truck", kind: "text", cell: "mono", width: "110px", align: "start", priority: 2 },
    { key: "driver", label: "Driver", kind: "text", cell: "text", width: "130px", align: "start", priority: 3 },
    { key: "rep", label: "Sales rep", kind: "text", cell: "text", width: "130px", align: "start", priority: 3 },
    { key: "stops", label: "Stops", kind: "number", cell: "num", width: "80px", align: "end", priority: 2 },
    { key: "bags", label: "Bags", kind: "number", cell: "num", total: "sum", width: "90px", align: "end", priority: 1 },
    { key: "tonnes", label: "Tonnes", kind: "number", cell: "num", total: "sum", width: "90px", align: "end", priority: 2 },
    { key: "createdAt", label: "Created", kind: "date", cell: "date", hidden: true, width: "150px", align: "end", priority: 3 },
    { key: "issued", label: "Dispatch", kind: "text", cell: "mono", width: "110px", align: "end", priority: 2 },
  ],
  rowHref: "/milling/deliveries/{id}",
  rowMenu: [{ key: "open", label: "Open", requires: MILL_VIEW, do: { href: "/milling/deliveries/{id}" } }],
  bulk: [{ key: "export" }],
  primary: { label: "Plan a trip", icon: "plus", requires: mill("delivery.manage"), sheet: "mill-trip-new" },
  card: { title: "code", badge: "state", figure: "bags", meta: "{customers}", meta2: "{vehicle} · {issued}" },
  empty: {
    icon: "Truck",
    title: "No trips yet",
    line: "A trip is one truck leaving the factory: its deliveries and spare bags, loaded by batch, cleared at the gate.",
    primary: { label: "Plan a trip", sheet: "mill-trip-new", requires: mill("delivery.manage") },
  },
};

/** Despatch › Routes (canvas DS-B2): the routes the trucks run, their stops, days and usual vehicle. */
const routes: ListSpec = {
  noun: "routes",
  read: MILL_VIEW,
  search: { placeholder: "Search routes", keys: ["code", "name", "areas", "vehicle"] },
  filters: [
    {
      key: "show",
      label: "Show",
      type: "choice",
      any: "Both",
      default: "running",
      options: [
        { value: "running", label: "Running", where: [{ column: "stateKey", op: "is", value: ["ACTIVE"] }] },
        { value: "stopped", label: "Stopped", where: [{ column: "stateKey", op: "is", value: ["STOPPED"] }] },
      ],
    },
  ],
  sorts: [{ key: "code", label: "Code", rules: [{ column: "code", dir: "asc" }] }],
  columns: [
    { key: "code", label: "Route", kind: "code", cell: "ref", width: "90px", align: "start", priority: 1 },
    { key: "name", label: "Name", kind: "text", cell: "link", width: "minmax(160px,1fr)", align: "start", priority: 1 },
    { key: "areas", label: "Areas", kind: "text", cell: "muted", width: "minmax(160px,1.2fr)", align: "start", priority: 2 },
    { key: "stops", label: "Stops", kind: "number", cell: "num", total: "sum", width: "80px", align: "end", priority: 1 },
    { key: "days", label: "Days", kind: "text", cell: "text", width: "140px", align: "start", priority: 2 },
    { key: "vehicle", label: "Vehicle", kind: "text", cell: "mono", width: "110px", align: "start", priority: 2 },
    { key: "km", label: "Last trip km", kind: "number", cell: "num", width: "110px", align: "end", priority: 3 },
  ],
  rowHref: "/milling/routes/{id}",
  bulk: [{ key: "export" }],
  primary: { label: "New route", icon: "plus", requires: mill("delivery.manage"), sheet: "mill-route-new" },
  card: { title: "name", badge: "code", figure: "stops", meta: "{areas}", meta2: "{days} · {vehicle}" },
  empty: {
    icon: "MapTrifold",
    title: "No routes yet",
    line: "A route is the shops a truck visits on its days, in order. Trips and the rep's day start from it.",
    primary: { label: "New route", sheet: "mill-route-new", requires: mill("delivery.manage") },
  },
};

/**
 * Despatch › Orders (Grandmeal spec, Stage 2): Pending → Ongoing → Complete
 * → Closed, or Cancelled. Marketing logs; the accountant or a manager assigns a rep; the
 * rep moves an order to Ongoing, applies the customer's voucher and cancels;
 * accounting closes. A rep sees their orders; marketing what it logged.
 */
const orders: ListSpec = {
  noun: "orders",
  read: MILL_VIEW,
  search: { placeholder: "Search orders", keys: ["code", "customer", "destination", "products", "rep", "agent"] },
  tabs: [
    { key: "pending", label: "Pending", where: [{ column: "stateKey", op: "is", value: ["PENDING"] }], empty: "No order is waiting to be worked." },
    { key: "ongoing", label: "Ongoing", where: [{ column: "stateKey", op: "is", value: ["ONGOING"] }], empty: "No order is being scheduled or on a truck." },
    { key: "complete", label: "Complete", where: [{ column: "stateKey", op: "is", value: ["COMPLETE"] }], empty: "No order is waiting for accounting to close it." },
    { key: "closed", label: "Closed", where: [{ column: "stateKey", op: "is", value: ["CLOSED", "CANCELLED"] }] },
    { key: "all", label: "All", where: [] },
  ],
  filters: [
    { key: "date", label: "Needed", type: "period", any: "Any time", column: "date", primary: true, default: "any" },
    { key: "customer", label: "Customer", type: "choice", any: "Any", primary: true, optionsFromLoader: true, column: "customer" },
  ],
  sorts: [{ key: "newest", label: "Newest first", rules: [{ column: "createdAt", dir: "desc" }] }],
  groups: ["customer", "state", "rep", "agent", "destination"],
  columns: [
    { key: "code", label: "Order", kind: "code", cell: "ref", width: "140px", align: "start", priority: 1 },
    { key: "customer", label: "Customer", kind: "text", cell: "text", width: "minmax(180px,1.4fr)", align: "start", priority: 1 },
    { key: "products", label: "Products", kind: "text", cell: "muted", width: "minmax(160px,1.2fr)", align: "start", priority: 3 },
    { key: "state", label: "State", kind: "status", cell: "state", tones: { Pending: "hollow", Ongoing: "info", Complete: "warn", Closed: "ok", Cancelled: "hollow" }, width: "120px", align: "start", priority: 1 },
    { key: "rep", label: "Sales rep", kind: "text", cell: "text", width: "140px", align: "start", priority: 2 },
    { key: "agent", label: "Logged by", kind: "text", cell: "muted", width: "140px", align: "start", priority: 3 },
    { key: "bags", label: "Bags", kind: "number", cell: "num", total: "sum", width: "80px", align: "end", priority: 1 },
    { key: "kg", label: "Kg", kind: "number", cell: "num", total: "sum", width: "100px", align: "end", priority: 3 },
    { key: "createdAt", label: "Logged", kind: "date", cell: "date", hidden: true, width: "150px", align: "end", priority: 3 },
    { key: "needed", label: "Needed", kind: "date", cell: "date", dayFormat: "medium", width: "120px", align: "end", priority: 2 },
  ],
  rowHref: "/milling/collections/{customerId}",
  rowMenu: [
    { key: "quotation", label: "Download the quotation (PDF)", requires: [...mill("order.log"), ...mill("order.assign"), ...mill("order.work")], when: [{ column: "stateKey", op: "isNot", value: ["CANCELLED"] }], do: { href: "/api/milling/customer-orders/{id}/quote?download=1" } },
    { key: "assign", label: "Assign a sales rep", requires: mill("order.assign"), when: [{ column: "stateKey", op: "is", value: ["PENDING", "ONGOING"] }], do: { sheet: "mill-order-assign" } },
    { key: "ongoing", label: "Customer confirmed", requires: mill("order.work"), when: [{ column: "stateKey", op: "is", value: ["PENDING"] }, { column: "assigned", op: "is", value: ["Yes"] }], do: { confirm: { title: "Has the customer confirmed?", body: "The order moves to Ongoing, ready to be put on a trip.", confirm: "Mark Ongoing" }, endpoint: "/api/milling/customer-orders/ongoing-many" } },
    { key: "voucher-new", label: "Issue the customer a voucher", requires: mill("voucher.issue"), when: [{ column: "stateKey", op: "is", value: ["PENDING", "ONGOING"] }], do: { sheet: "mill-voucher-new" } },
    { key: "voucher", label: "Apply voucher", requires: mill("order.work"), when: [{ column: "stateKey", op: "is", value: ["PENDING", "ONGOING"] }], do: { sheet: "mill-order-voucher" } },
    { key: "cancel", label: "Cancel", tone: "bad", separated: true, requires: mill("order.work"), when: [{ column: "stateKey", op: "is", value: ["PENDING", "ONGOING"] }], do: { sheet: "mill-order-cancel" } },
  ],
  bulk: [
    { key: "assign", label: "Assign a sales rep", requires: mill("order.assign"), when: [{ column: "stateKey", op: "is", value: ["PENDING", "ONGOING"] }], do: { sheet: "mill-order-assign" } },
    { key: "ongoing", label: "Customer confirmed", requires: mill("order.work"), when: [{ column: "stateKey", op: "is", value: ["PENDING"] }, { column: "assigned", op: "is", value: ["Yes"] }], do: { confirm: { title: "Have these customers confirmed?", body: "Each order moves to Ongoing. One that is another rep's stays Pending.", confirm: "Mark Ongoing" }, endpoint: "/api/milling/customer-orders/ongoing-many" } },
    { key: "cancel", label: "Cancel", tone: "bad", requires: mill("order.work"), when: [{ column: "stateKey", op: "is", value: ["PENDING", "ONGOING"] }], do: { sheet: "mill-order-cancel" } },
    { key: "export" },
  ],
  primary: { label: "Log an order", icon: "plus", requires: mill("order.log"), sheet: "mill-order-new" },
  card: { title: "customer", badge: "state", figure: "bags", meta: "{code} · {rep} · {products}", metaMono: ["code"] },
  empty: {
    icon: "ClipboardText",
    title: "No orders yet",
    line: "Marketing logs the orders it wins. The accountant or a manager assigns each to a sales rep, who confirms it with the customer and puts it on a trip.",
    primary: { label: "Log an order", sheet: "mill-order-new", requires: mill("order.log") },
  },
};

const def = (key: string, title: string, href: string, list: ListSpec, sort: string, dir: "asc" | "desc"): ReportDefinition => ({
  ...LIST_BASE,
  key,
  title,
  href,
  params: [],
  columns: list.columns,
  defaults: { sort: [{ column: sort, dir }] },
  list,
});

export const DESPATCHES_LIST = def("milling-despatch-list", "Trips", "/milling/deliveries", despatches, "createdAt", "desc");
export const ROUTES_LIST = def("milling-route-list", "Routes", "/milling/routes", routes, "code", "asc");
export const ORDERS_LIST = def("milling-order-list", "Orders", "/milling/orders", orders, "createdAt", "desc");
