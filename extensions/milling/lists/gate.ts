import type { ListSpec, ReportDefinition } from "@/lib/reports/types";

import { LIST_BASE, mill } from "./shared";

/**
 * The gate (Grandmeal spec, Stage 3): security's app. Each truck loaded and
 * waiting to go out, or out and coming back, with its driver's readings.
 * Security checks the truck and approves it once the driver has recorded fuel,
 * odometer and time; only then does the trip go Out, or Returned.
 */
const gate: ListSpec = {
  noun: "trucks",
  read: mill("gate.approve"),
  search: { placeholder: "Search trucks", keys: ["truck", "driver", "code"] },
  tabs: [
    { key: "out", label: "Going out", where: [{ column: "directionKey", op: "is", value: ["OUT"] }], empty: "No truck is waiting to go out." },
    { key: "in", label: "Coming in", where: [{ column: "directionKey", op: "is", value: ["IN"] }], empty: "No truck is out." },
  ],
  filters: [],
  sorts: [{ key: "ready", label: "Ready first", rules: [{ column: "readyKey", dir: "desc" }] }],
  groups: [],
  columns: [
    { key: "truck", label: "Truck", kind: "text", cell: "text", width: "minmax(160px,1.2fr)", align: "start", priority: 1 },
    { key: "code", label: "Trip", kind: "code", cell: "mono", width: "130px", align: "start", priority: 2 },
    { key: "driver", label: "Driver", kind: "text", cell: "text", width: "140px", align: "start", priority: 1 },
    { key: "ready", label: "Driver's readings", kind: "status", cell: "state", tones: { Recorded: "ok", "Not yet": "pending" }, width: "150px", align: "start", priority: 1 },
    { key: "readings", label: "Fuel and odometer", kind: "text", cell: "mono", width: "160px", align: "end", priority: 2 },
    { key: "bags", label: "Bags", kind: "number", cell: "num", width: "80px", align: "end", priority: 2 },
  ],
  rowHref: "/milling/deliveries/{id}",
  rowMenu: [
    { key: "approve", label: "Approve at the gate", requires: mill("gate.approve"), when: [{ column: "readyKey", op: "is", value: ["1"] }], do: { confirm: { title: "Approve the truck?", body: "You have checked it. Going out, its bags move to the truck; coming in, the trip is back.", confirm: "Approve" }, endpoint: "/api/milling/deliveries/gate-many" } },
  ],
  bulk: [{ key: "approve", label: "Approve at the gate", requires: mill("gate.approve"), when: [{ column: "readyKey", op: "is", value: ["1"] }], do: { confirm: { title: "Approve these trucks?", body: "Each one you have checked.", confirm: "Approve" }, endpoint: "/api/milling/deliveries/gate-many" } }],
  card: { title: "truck", badge: "ready", figure: "bags", meta: "{driver} · {readings}", action: "approve" },
  empty: { icon: "Truck", title: "Nothing at the gate", line: "Trucks waiting to go out or coming back in show here once loaded." },
};

export const GATE_LIST: ReportDefinition = { ...LIST_BASE, key: "milling-gate", title: "Gate", href: "/milling/gate", params: [], columns: gate.columns, defaults: { sort: [{ column: "readyKey", dir: "desc" }] }, list: gate };
