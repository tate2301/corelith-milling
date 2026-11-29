import { fetchJson } from "@/lib/api-client";
import type { TripView as Detail } from "@/lib/milling/distribution/trip-view";
import type { HistoryEntry } from "@/lib/milling/records/history";
import type { Grant, RailGroup, RecordAction, RecordKind, RecordStep } from "@/lib/retail/record-kinds/types";

import { historyRail } from "./shared";

export type TripView = Detail & { history: HistoryEntry[] };

const MANAGE: Grant = ["ext:milling", "delivery.manage"];
const ASSIGN: Grant = ["ext:milling", "order.assign"];
const STORES: Grant = ["ext:milling", "stock.move"];
const DRIVE: Grant = ["ext:milling", "delivery.own"];
const GATE: Grant = ["ext:milling", "gate.approve"];
const CLOSE: Grant = ["ext:milling", "order.close"];
const ORDER = ["PLANNED", "LOADED", "OUT", "RETURNED", "BALANCED", "CLOSED"];
const LABEL: Record<string, string> = { PLANNED: "Planned", LOADED: "Loaded", OUT: "Out", RETURNED: "Returned", BALANCED: "Balanced", CLOSED: "Closed", CANCELLED: "Cancelled" };
const TONE: Record<string, "plain" | "info" | "warn" | "ok"> = { PLANNED: "plain", LOADED: "info", OUT: "info", RETURNED: "warn", BALANCED: "warn", CLOSED: "ok", CANCELLED: "plain" };

const kg = (value: number) => `${value.toLocaleString("en-GB", { maximumFractionDigits: 0 })} kg`;
const when = (value: string | null) =>
  value ? new Date(value).toLocaleString("en-GB", { timeZone: "Africa/Harare", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const gate = (id: string, action: "gate-out" | "gate-in", done: string): RecordAction["do"] => ({ post: { url: `/api/milling/deliveries/${id}/${action}`, body: {}, done } });
const bags = (trip: TripView) => trip.load.reduce((sum, line) => sum + line.bags, 0);
const count = (value: number) => `${value.toLocaleString("en-GB")} ${value === 1 ? "bag" : "bags"}`;

function primary(trip: TripView): RecordAction | null {
  const id = trip.trip.id;
  const over = trip.trip.capacityKg !== null && trip.trip.loadKg > trip.trip.capacityKg;
  switch (trip.trip.status) {
    case "PLANNED":
      return trip.proposal.length
        ? { key: "load", label: "Load the truck", requires: [STORES], do: { sheet: "mill-trip-load", id } }
        : { key: "assign", label: "Assign an order", requires: [ASSIGN], do: { sheet: "mill-trip-assign", id } };
    case "LOADED":
      return trip.trip.driverOutAt
        ? { key: "gate-out", label: "Approve out at the gate", requires: [GATE], disabled: over ? "Over the truck's capacity." : undefined, do: gate(id, "gate-out", `${trip.trip.code} is out`) }
        : { key: "driver-out", label: "Record fuel and odometer out", requires: [DRIVE], do: { sheet: "mill-trip-driver-out", id } };
    case "OUT":
      return trip.trip.driverInAt
        ? { key: "gate-in", label: "Approve back in at the gate", requires: [GATE], do: gate(id, "gate-in", `${trip.trip.code} is back`) }
        : { key: "driver-in", label: "Record fuel and odometer in", requires: [DRIVE], do: { sheet: "mill-trip-driver-in", id } };
    case "RETURNED":
      return { key: "count", label: "Count the bags back", requires: [STORES], do: { sheet: "mill-trip-count", id } };
    case "BALANCED":
      return trip.load.some((line) => line.missingBags > 0 && !line.missingSettlement)
        ? { key: "settle", label: "Settle missing bags", requires: [CLOSE], do: { sheet: "mill-trip-settle", id } }
        : { key: "close", label: "Close the trip", requires: [CLOSE], do: { post: { url: `/api/milling/deliveries/${id}/close`, body: {}, done: `${trip.trip.code} closed` } } };
    default:
      return null;
  }
}

function actions(trip: TripView): RecordAction[] {
  const id = trip.trip.id;
  if (trip.trip.status !== "PLANNED") return [];
  return [
    ...(trip.proposal.length ? [{ key: "assign", label: "Assign an order", requires: [ASSIGN], do: { sheet: "mill-trip-assign", id } } as RecordAction] : []),
    { key: "spares", label: "Spare bags", requires: [MANAGE], do: { sheet: "mill-trip-spares", id } },
  ];
}

function more(trip: TripView): RecordAction[] {
  const id = trip.trip.id;
  const rows: RecordAction[] = [];
  if (trip.trip.status === "PLANNED") {
    for (const delivery of trip.deliveries.filter((entry) => entry.status === "ASSIGNED")) {
      rows.push({ key: `remove-${delivery.id}`, label: `Take ${delivery.order} off`, sub: delivery.customer, requires: [ASSIGN], do: { post: { url: `/api/milling/deliveries/${id}/remove`, body: { deliveryId: delivery.id }, done: `${delivery.order} taken off` } } });
    }
  }
  if (trip.trip.status === "LOADED") rows.push({ key: "reopen", label: "Reopen the load", requires: [STORES], do: { post: { url: `/api/milling/deliveries/${id}/reopen`, body: {}, done: "Load reopened" } } });
  if (["PLANNED", "LOADED"].includes(trip.trip.status)) rows.push({ key: "cancel", label: "Cancel the trip", tone: "bad", requires: [MANAGE], do: { sheet: "mill-trip-cancel", id } });
  return rows;
}

function rail(trip: TripView): RailGroup[] {
  return [
    {
      title: "Trip",
      rows: [
        { key: "truck", label: "Truck", value: trip.vehicle ? `${trip.vehicle.equipmentCode} ${trip.vehicle.registration ?? trip.vehicle.name}` : "—", mono: true },
        { key: "route", label: "Route", value: trip.route ?? "None", muted: !trip.route },
        { key: "driver", label: "Driver", value: trip.driver ?? "—" },
        { key: "rep", label: "Sales rep", value: trip.rep ?? "—" },
        { key: "date", label: "Dispatch date", value: trip.trip.dispatchDate ?? "—", mono: true },
      ],
    },
    {
      title: "Gate",
      rows: [
        { key: "out", label: "Out", value: trip.trip.dispatchedAt ? `${when(trip.trip.dispatchedAt)} · ${trip.gateOutBy ?? ""}` : "—", mono: true },
        { key: "readings-out", label: "Readings out", value: trip.trip.driverOutAt ? `${trip.trip.fuelOutLitres} L · ${trip.trip.odometerOut?.toLocaleString("en-GB")} km` : "—", mono: true },
        { key: "in", label: "Back", value: trip.trip.returnedAt ? `${when(trip.trip.returnedAt)} · ${trip.gateInBy ?? ""}` : "—", mono: true },
        { key: "readings-in", label: "Readings in", value: trip.trip.driverInAt ? `${trip.trip.fuelInLitres} L · ${trip.trip.odometerIn?.toLocaleString("en-GB")} km` : "—", mono: true },
        { key: "fuel", label: "Fuel used", value: trip.trip.fuelLitres === null ? "—" : `${trip.trip.fuelLitres} L`, mono: true },
      ],
    },
    {
      title: "Load",
      rows: [
        { key: "load", label: "Loaded", value: trip.trip.loadKg ? kg(trip.trip.loadKg) : "Not yet", mono: true, warn: trip.trip.capacityKg !== null && trip.trip.loadKg > trip.trip.capacityKg ? `Over capacity by ${kg(trip.trip.loadKg - trip.trip.capacityKg)}.` : undefined },
        { key: "capacity", label: "Truck takes", value: trip.trip.capacityKg === null ? "No capacity set" : kg(trip.trip.capacityKg), mono: true, muted: trip.trip.capacityKg === null },
        { key: "batches", label: "Batches", value: [...new Set(trip.load.map((line) => line.batch))].join(", ") || "—", mono: true },
        { key: "spares", label: "Spare bags left", value: trip.spares.length ? trip.spares.map((spare) => `${spare.left} of ${spare.bags} ${spare.product}`).join(", ") : "None" },
      ],
    },
    historyRail(trip.history),
  ];
}

/**
 * A trip (Grandmeal spec, Stages 3 to 6) on core's RecordFrame: its truck,
 * driver, rep and route, its stops and load, the gate, and its history. What
 * comes next is the primary, for the person the spec names.
 */
export const tripKind: RecordKind<TripView> = {
  type: "MillingDelivery",
  back: { label: "Trips", href: "/milling/deliveries" },
  queryKey: (id) => ["milling-trip", id],
  load: async (id) => {
    const [detail, history] = await Promise.all([
      fetchJson<Detail>(`/api/milling/deliveries/${id}`),
      fetchJson<HistoryEntry[]>(`/api/milling/history?entityType=MillingDelivery&entityId=${id}`).catch(() => []),
    ]);
    return { ...detail, history };
  },
  title: (trip) => [trip.route, trip.vehicle?.name].filter(Boolean).join(", ") || trip.trip.code,
  reference: (trip) => trip.trip.code,
  primary,
  actions,
  more,
  banner: (trip) => {
    const open = trip.exceptions.filter((exception) => exception.status === "OPEN");
    if (open.length) return { lead: `${open[0]!.title}.`, text: "It waits for management under Exceptions." };
    const off = trip.balance.filter((row) => !row.balances);
    if (off.length) return { lead: "The count does not balance.", text: off.map((row) => row.product).join(", "), tone: "bad" };
    return null;
  },
  steps: (trip): RecordStep[] => {
    if (trip.trip.status === "CANCELLED") return [];
    const at = ORDER.indexOf(trip.trip.status);
    return ORDER.map((status, index) => ({ label: LABEL[status]!, state: index < at ? "done" : index === at ? "now" : "todo" }));
  },
  chips: (trip) => [{ label: LABEL[trip.trip.status] ?? trip.trip.status, tone: TONE[trip.trip.status] ?? "plain" }],
  figure: (trip) => {
    const out = trip.trip.odometerOut;
    const back = trip.trip.odometerIn;
    return out !== null && back !== null ? { label: "Distance", value: `${(back - out).toLocaleString("en-GB")} km` } : { label: "Load", value: count(bags(trip)) };
  },
  kpis: (trip) => {
    const delivered = trip.deliveries.flatMap((delivery) => delivery.lines).reduce((sum, line) => sum + (line.deliveredBags ?? 0), 0);
    const sold = trip.routeSales.reduce((sum, sale) => sum + sale.bags, 0);
    const back = trip.load.reduce((sum, line) => sum + line.returnedBags, 0);
    const damaged = trip.load.reduce((sum, line) => sum + line.damagedBags, 0);
    const missing = trip.load.reduce((sum, line) => sum + line.missingBags, 0);
    const deliveries = trip.deliveries.filter((delivery) => delivery.status !== "CANCELLED").length;
    const spare = trip.spares.reduce((sum, row) => sum + row.bags, 0);
    return [
      { label: "Loaded", value: count(bags(trip)), note: `${deliveries} ${deliveries === 1 ? "delivery" : "deliveries"} · ${spare} spare` },
      { label: "Delivered", value: count(delivered), note: `${count(sold)} sold on the route` },
      { label: "Back", value: count(back), note: "Counted back into the store" },
      { label: "Damaged or missing", value: count(damaged + missing), ...(damaged + missing ? { lead: "Shortfall", leadTone: "warn" as const } : {}), note: `${damaged} damaged · ${missing} missing` },
    ];
  },
  tabs: [{ key: "stops", label: "Stops", source: "milling-delivery-lines", parent: "delivery" }],
  rail,
  invalidates: [["list"], ["reports"], ["milling"]],
};
