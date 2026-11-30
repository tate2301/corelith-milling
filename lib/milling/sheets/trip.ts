import { z } from "zod";

import type { MillLookups } from "@/components/milling/mill-ui";
import { fetchJson } from "@/lib/api-client";
import type { TripView } from "@/lib/milling/distribution/trip-view";
import type { SheetKind, SheetValues } from "@/lib/workspace/sheet-kind";

import { idOf, labels, numberOf, text, type Choice } from "./choices";
import { slotFields, slotItems, type Slot } from "./slots";

/**
 * A trip's steps as sheets (Grandmeal spec, Stages 3 to 6), each for the
 * person the spec names; the service checks again. The trip page's primary
 * opens the next one.
 */

const SLOTS = 40;
const whole = z.string().regex(/^\d+$/, "A whole number of bags.");
const decimal = z.string().regex(/^\d+(\.\d{1,2})?$/, "A number.");
const detail = (id: string | null) => fetchJson<TripView>(`/api/milling/deliveries/${id}`);
const post = (id: string | null, action: string, body: unknown) => ({ method: "POST" as const, url: `/api/milling/deliveries/${id}/${action}`, body });
const INVALIDATE = [["list"], ["reports"], ["milling"], ["milling-trip"]];
const at = (values: SheetValues, key: string) => numberOf(values[key]) ?? 0;

/** The accountant or a manager puts an Ongoing order on the trip's route on it, as one delivery. */
const assign: SheetKind = {
  title: (_ctx, values) => `Assign an order to ${String(values._code ?? "the trip")}`,
  sub: "All the order's bags left go on as one delivery. They are kept in the store, oldest batch first.",
  cur: "US$",
  load: async (ctx) => {
    const [trip, orders] = await Promise.all([detail(ctx.id), fetchJson<{ rows: Array<{ id: string; code: string; customer: string; bags: number }> }>("/api/milling/customer-orders?status=ONGOING")]);
    const on = new Set(trip.deliveries.filter((delivery) => delivery.status !== "CANCELLED").map((delivery) => delivery.orderId));
    const _order: Choice[] = orders.rows.filter((row) => !on.has(row.id)).map((row) => ({ id: row.id, label: `${row.code} · ${row.customer} · ${row.bags} bags` }));
    return { _code: trip.trip.code, _route: trip.route, _order, order: _order[0]?.label ?? "" };
  },
  sections: [{ fields: [{ id: "order", t: "text", l: "Order", o: (values) => labels(values, "order"), needed: "Choose the order.", h: (values) => (values._route ? `Only customers on ${String(values._route)}.` : "Ongoing orders only.") }] }],
  note: "",
  primary: "Assign",
  done: "Order assigned",
  submit: (values, ctx) => post(ctx.id, "assign", { orderId: idOf(values, "order") }),
  invalidate: INVALIDATE,
  requires: [["ext:milling", "order.assign"]],
};

/** The manager sets the spare bags, per product, for the rep to sell along the way. */
const spares: SheetKind = {
  title: (_ctx, values) => `Spare bags on ${String(values._code ?? "the trip")}`,
  sub: "For route sales. They are kept in the store, oldest batch first, and loaded with the deliveries.",
  cur: "US$",
  load: async (ctx) => {
    const [trip, lookups] = await Promise.all([detail(ctx.id), fetchJson<MillLookups>("/api/milling/lookups")]);
    const products: Slot[] = lookups.products.filter((product) => product.unit === "BAG").slice(0, SLOTS).map((product) => ({ id: product.id, name: product.name }));
    return { _code: trip.trip.code, _products: products, ...Object.fromEntries(products.map((product, index) => [`bags${index}`, String(trip.spares.find((spare) => spare.productId === product.id)?.bags ?? "")])) };
  },
  sections: [{ fields: slotFields("products", SLOTS, (index, item) => [{ id: `bags${index}`, t: "text", l: "", lw: (values) => item(values)?.name ?? "", mono: true, right: true, inputMode: "numeric", opt: true, optQuiet: true, p: "0", schema: z.string().refine((value) => !value || whole.safeParse(value).success, "A whole number of bags.") }]) }],
  note: "",
  primary: "Save spares",
  done: "Spare bags set",
  submit: (values, ctx) => post(ctx.id, "spares", { spares: slotItems(values, "products").map((product, index) => ({ productId: product.id, bags: at(values, `bags${index}`) })) }),
  invalidate: INVALIDATE,
  requires: [["ext:milling", "delivery.manage"]],
};

type Batch = { productId: string; product: string; lotId: string; code: string; producedOn: string; free: number; kept: number };

/** Stores loads the truck by batch: the oldest proposed first; the bags of each product must equal its deliveries and spares. */
const load: SheetKind = {
  title: (_ctx, values) => `Load ${String(values._code ?? "the truck")}`,
  sub: (_ctx, values) => `${String(values._need ?? "")}. The oldest batches are proposed. Scan each bag as it goes on, or type the bags by batch.`.trim(),
  wide: true,
  cur: "US$",
  load: async (ctx) => {
    const trip = await detail(ctx.id);
    const batches: Batch[] = trip.proposal.flatMap((row) => row.store.map((batch) => ({ productId: row.productId, product: row.product, lotId: batch.lotId, code: batch.code, producedOn: batch.producedOn, free: batch.free, kept: batch.kept })));
    return {
      _code: trip.trip.code,
      _need: trip.proposal.map((row) => `${row.bags} × ${row.product}`).join(", "),
      _needs: Object.fromEntries(trip.proposal.map((row) => [row.productId, row.bags])),
      _batches: batches.slice(0, SLOTS).map((batch) => ({ id: batch.lotId, name: `${batch.product} · batch ${batch.code}`, sub: `made ${batch.producedOn}, ${batch.kept + batch.free} in the store` })),
      _meta: batches,
      ...Object.fromEntries(batches.slice(0, SLOTS).map((batch, index) => [`bags${index}`, batch.kept ? String(batch.kept) : ""])),
    };
  },
  sections: [
    {
      fields: [
        {
          id: "scan",
          t: "text",
          l: "Scan a bag",
          opt: true,
          optQuiet: true,
          mono: true,
          p: "Scan the batch number or the bag's barcode",
          h: (values) => String(values._scanned ?? "Each scan adds one bag: to that batch, or to the oldest batch of that product with bags left."),
          follow: async (value, values) => {
            const code = text(value).toUpperCase();
            if (!code) return null;
            const meta = (values._meta as Batch[] | undefined) ?? [];
            const room = (index: number) => at(values, `bags${index}`) < meta[index]!.kept + meta[index]!.free;
            // The batch number printed on the bag, or else the product's barcode: its oldest batch with bags left.
            let index = meta.findIndex((batch, at_) => batch.code.toUpperCase() === code && at_ < SLOTS);
            if (index < 0) {
              const found = await fetchJson<{ product: { id: string; name: string } | null }>(`/api/milling/production-runs/scan?code=${encodeURIComponent(code)}`).catch(() => ({ product: null }));
              index = found.product ? meta.findIndex((batch, at_) => batch.productId === found.product!.id && at_ < SLOTS && room(at_)) : -1;
            }
            if (index < 0) return { scan: "", _scanned: `${code} is not a batch or product on this load.` };
            if (!room(index)) return { scan: "", _scanned: `Batch ${meta[index]!.code} has no more bags in the store.` };
            const bags = at(values, `bags${index}`) + 1;
            return { scan: "", [`bags${index}`]: String(bags), _scanned: `${meta[index]!.product} · batch ${meta[index]!.code}: ${bags} loaded.` };
          },
        },
      ],
    },
    {
      fields: slotFields("batches", SLOTS, (index, item) => [
        {
          id: `bags${index}`,
          t: "text",
          l: "",
          lw: (values) => item(values)?.name ?? "",
          h: (values) => item(values)?.sub ?? "",
          mono: true,
          right: true,
          inputMode: "numeric",
          opt: true,
          optQuiet: true,
          p: "0",
          schema: z.string().refine((value) => !value || whole.safeParse(value).success, "A whole number of bags."),
        },
      ]),
    },
  ],
  note: (values) => {
    const meta = (values._meta as Batch[] | undefined) ?? [];
    const needs = (values._needs as Record<string, number> | undefined) ?? {};
    const off = Object.entries(needs)
      .map(([productId, bags]) => ({ name: meta.find((batch) => batch.productId === productId)?.product ?? "", bags, loaded: meta.reduce((sum, batch, index) => sum + (batch.productId === productId ? at(values, `bags${index}`) : 0), 0) }))
      .filter((row) => row.loaded !== row.bags);
    return off.length ? off.map((row) => `${row.name}: ${row.loaded} of ${row.bags}`).join("; ") : "The load matches the deliveries and spares.";
  },
  primary: "Loaded",
  done: (_result, values) => `${String(values._code ?? "Trip")} is loaded`,
  submit: (values, ctx) => {
    const meta = (values._meta as Batch[] | undefined) ?? [];
    return post(ctx.id, "load", { batches: meta.slice(0, SLOTS).map((batch, index) => ({ productId: batch.productId, lotId: batch.lotId, bags: at(values, `bags${index}`) })).filter((batch) => batch.bags > 0) });
  },
  invalidate: INVALIDATE,
  requires: [["ext:milling", "stock.move"]],
};

/** The driver's readings: fuel in the tank and the odometer, out or back in. The time is the system's; security approves at the gate. */
function readings(direction: "out" | "in"): SheetKind {
  return {
    title: (_ctx, values) => `${direction === "out" ? "Leaving" : "Back"}: ${String(values._code ?? "")}`.trim(),
    sub: direction === "out" ? "Security checks the truck and approves it at the gate after this." : "Security approves the return at the gate after this.",
    cur: "US$",
    load: async (ctx) => {
      const trip = await detail(ctx.id);
      return { _code: trip.trip.code, _out: trip.trip.odometerOut, fuel: "", odometer: "" };
    },
    sections: [
      {
        fields: [
          { id: "fuel", t: "text", l: "Fuel in the tank, litres", half: true, mono: true, right: true, inputMode: "decimal", needed: "Read the fuel.", schema: decimal },
          { id: "odometer", t: "text", l: "Odometer, km", half: true, mono: true, right: true, inputMode: "decimal", needed: "Read the odometer.", schema: decimal, h: (values) => (direction === "in" && values._out !== null && values._out !== undefined ? `It left at ${String(values._out)} km.` : "") },
        ],
      },
    ],
    note: (values) => {
      const out = numberOf(values._out);
      const back = numberOf(values.odometer);
      return direction === "in" && out !== null && back !== null && back > out ? `${(back - out).toLocaleString("en-GB")} km on this trip.` : "";
    },
    primary: "Save readings",
    done: "Readings saved; security approves at the gate",
    submit: (values, ctx) => post(ctx.id, direction === "out" ? "driver-out" : "driver-in", { fuelLitres: text(values.fuel), odometer: text(values.odometer) }),
    invalidate: INVALIDATE,
    requires: [["ext:milling", "delivery.own"]],
  };
}

type LoadLine = TripView["load"][number];

/** Stores counts the bags back by batch: what came back and what was damaged, with why. The rest is missing. */
const count: SheetKind = {
  title: (_ctx, values) => `Count ${String(values._code ?? "the truck")} back`,
  sub: "Bags back go into the store under the same batch. Damaged bags are written off; what is neither is missing, for accounting to settle.",
  wide: true,
  cur: "US$",
  load: async (ctx) => {
    const trip = await detail(ctx.id);
    return {
      _code: trip.trip.code,
      _lines: trip.load.slice(0, SLOTS).map((line: LoadLine) => ({ id: line.id, name: `${line.product} · batch ${line.batch}`, sub: `${line.bags} loaded` })),
      ...Object.fromEntries(trip.load.slice(0, SLOTS).flatMap((line, index) => [[`back${index}`, "0"], [`damaged${index}`, "0"], [`why${index}`, ""]])),
    };
  },
  sections: [
    {
      fields: slotFields("lines", SLOTS, (index, item) => [
        { id: `back${index}`, t: "text", l: "Back in the store", lw: (values) => `${item(values)?.name ?? ""}: back`, h: (values) => item(values)?.sub ?? "", half: true, mono: true, right: true, inputMode: "numeric", schema: whole },
        { id: `damaged${index}`, t: "text", l: "Damaged", half: true, mono: true, right: true, inputMode: "numeric", schema: whole },
        { id: `why${index}`, t: "text", l: "Why damaged", opt: true, show: (values) => at(values, `damaged${index}`) > 0, needed: "Say why they were damaged." },
      ]),
    },
  ],
  note: "",
  primary: "Count back",
  done: (_result, values) => `${String(values._code ?? "Trip")} counted back`,
  submit: (values, ctx) => post(ctx.id, "count", { batches: slotItems(values, "lines").map((line, index) => ({ lineId: line.id, returnedBags: at(values, `back${index}`), damagedBags: at(values, `damaged${index}`), damageReason: text(values[`why${index}`]) || null })) }),
  invalidate: INVALIDATE,
  requires: [["ext:milling", "stock.move"]],
};

const SETTLE: Record<string, string> = { "Charge the driver": "CHARGE_DRIVER", "Charge the rep": "CHARGE_REP", "Write them off": "WRITE_OFF" };

/** Accounting settles missing bags: charged to the driver, to the rep, or written off. */
const settle: SheetKind = {
  title: "Settle missing bags",
  sub: (_ctx, values) => String(values._what ?? ""),
  cur: "US$",
  load: async (ctx) => {
    const trip = await detail(ctx.id);
    const missing = trip.load.filter((line) => line.missingBags > 0 && !line.missingSettlement);
    return { _line: missing.map((line) => ({ id: line.id, label: `${line.missingBags} × ${line.product}, batch ${line.batch}` })), line: missing[0] ? `${missing[0].missingBags} × ${missing[0].product}, batch ${missing[0].batch}` : "", _what: `${trip.trip.code}, driven by ${trip.driver ?? "—"}, rep ${trip.rep ?? "—"}.`, how: "Charge the driver" };
  },
  sections: [
    {
      fields: [
        { id: "line", t: "text", l: "Missing", o: (values) => labels(values, "line"), needed: "Choose the batch." },
        { id: "how", t: "seg", l: "Settle", o: Object.keys(SETTLE) },
        { id: "note", t: "area", l: "Note", rows: 2, needed: "Say how it was settled." },
      ],
    },
  ],
  note: "",
  primary: "Settle",
  done: "Missing bags settled",
  submit: (values, ctx) => post(ctx.id, "settle", { lineId: idOf(values, "line"), settlement: SETTLE[String(values.how)] ?? "WRITE_OFF", note: text(values.note) }),
  invalidate: INVALIDATE,
  requires: [["ext:milling", "order.close"]],
};

/** The manager cancels a trip before it leaves; every bag kept for it goes back. */
const cancel: SheetKind = {
  title: "Cancel the trip",
  sub: "Every bag kept for it goes back to the store. Its orders stay Ongoing for another trip.",
  cur: "US$",
  sections: [{ fields: [{ id: "reason", t: "area", l: "Why", rows: 3, needed: "Say why the trip is cancelled." }] }],
  note: "",
  primary: "Cancel trip",
  primaryTone: "danger",
  secondary: "Keep it",
  done: "Trip cancelled",
  submit: (values, ctx) => post(ctx.id, "cancel", { reason: text(values.reason) }),
  invalidate: INVALIDATE,
  requires: [["ext:milling", "delivery.manage"]],
};

type AwaitingRow = { id: string; kind: "delivery" | "sale"; code: string; customer: string; due: number; paid: number; open: number; payment: string | null };

/** Accounting confirms what reached the bank, EcoCash or the cash banked for a delivery or a route sale. Paid in full, it closes. */
const confirm: SheetKind = {
  title: (_ctx, values) => `Confirm the money for ${String(values._code ?? "")}`.trim(),
  sub: (_ctx, values) => String(values._what ?? ""),
  cur: "US$",
  load: async (ctx) => {
    const [row, lookups] = await Promise.all([
      fetchJson<AwaitingRow>(`/api/milling/awaiting-close/${ctx.id}`),
      fetchJson<{ accounts: Array<{ id: string; name: string }> }>("/api/milling/awaiting-close/accounts"),
    ]);
    const _account = lookups.accounts.map((account) => ({ id: account.id, label: account.name }));
    return {
      _code: row.code,
      _kind: row.kind,
      _what: `${row.customer}: $${row.due.toFixed(2)} due, the rep recorded $${row.paid.toFixed(2)} (${(row.payment ?? "").toLowerCase().replace("_", " ")}). $${row.open.toFixed(2)} is open.`,
      _account,
      account: _account[0]?.label ?? "",
      amount: row.open ? row.open.toFixed(2) : "",
    };
  },
  sections: [
    {
      fields: [
        { id: "amount", t: "text", l: "Reached the account", half: true, mono: true, right: true, inputMode: "decimal", opt: true, schema: z.string().refine((value) => !value || decimal.safeParse(value).success, "Dollars and cents."), h: "Leave it blank when nothing has come in: it stays Complete, on account." },
        { id: "account", t: "text", l: "Money account", half: true, o: (values) => labels(values, "account"), needed: "Choose the account." },
      ],
    },
  ],
  note: "",
  primary: "Confirm",
  done: "Payment confirmed",
  submit: (values, ctx) => ({ method: "POST", url: `/api/milling/awaiting-close/${ctx.id}`, body: { kind: values._kind, amount: text(values.amount) ? numberOf(values.amount) : null, bankAccountId: idOf(values, "account") } }),
  invalidate: INVALIDATE,
  requires: [["ext:milling", "order.close"]],
};

type Returnable = { sourceType: "DELIVERY" | "SALE"; code: string; customer: string; products: Array<{ id: string; name: string; sold: number; left: number }>; stores: Array<{ id: string; code: string; name: string }> };

/** Accounting takes bags back after a sale: a credit note in Books at the price billed; bags back go on hold for QC, the rest are written off. */
const takeBack: SheetKind = {
  title: (_ctx, values) => `Take bags back on ${String(values._code ?? "the sale")}`,
  sub: (_ctx, values) => `${String(values._customer ?? "")} is credited at the price billed. Bags back go into the store on hold until QC releases them; bags written off do not come back.`.trim(),
  wide: true,
  cur: "US$",
  load: async (ctx) => {
    const source = await fetchJson<Returnable>(`/api/milling/returns/${ctx.id}`);
    const _store = source.stores.map((store) => ({ id: store.id, label: `${store.code} · ${store.name}` }));
    return {
      _code: source.code,
      _customer: source.customer,
      _products: source.products.slice(0, SLOTS).map((product) => ({ id: product.id, name: product.name, sub: `${product.left} of ${product.sold} can come back` })),
      _store,
      store: _store.find((store) => store.label.startsWith("FG"))?.label ?? _store[0]?.label ?? "",
      ...Object.fromEntries(source.products.slice(0, SLOTS).flatMap((_, index) => [[`back${index}`, "0"], [`off${index}`, "0"]])),
    };
  },
  sections: [
    {
      fields: slotFields("products", SLOTS, (index, item) => [
        { id: `back${index}`, t: "text", l: "Back into stock", lw: (values) => `${item(values)?.name ?? ""}: back into stock`, h: (values) => item(values)?.sub ?? "", half: true, mono: true, right: true, inputMode: "numeric", schema: whole },
        { id: `off${index}`, t: "text", l: "Written off", half: true, mono: true, right: true, inputMode: "numeric", schema: whole },
      ]),
    },
    {
      fields: [
        { id: "store", t: "text", l: "Store", o: (values) => labels(values, "store"), show: (values) => slotItems(values, "products").some((_, index) => at(values, `back${index}`) > 0), needed: "Choose the store the bags come back into." },
        { id: "reason", t: "area", l: "Why they came back", rows: 2, needed: "Say why the bags came back." },
      ],
    },
  ],
  note: "",
  primary: "Credit and take back",
  done: (_result, values) => `Credit note raised on ${String(values._code ?? "the sale")}`,
  submit: (values, ctx) => ({
    method: "POST",
    url: `/api/milling/returns/${ctx.id}`,
    body: {
      reason: text(values.reason),
      stockLocationId: idOf(values, "store"),
      lines: slotItems(values, "products").flatMap((product, index) => [
        { productId: product.id, bags: at(values, `back${index}`), disposition: "BACK" },
        { productId: product.id, bags: at(values, `off${index}`), disposition: "WRITE_OFF" },
      ]),
    },
  }),
  invalidate: INVALIDATE,
  requires: [["ext:milling", "order.close"]],
};

export const TRIP_SHEETS: Record<string, SheetKind> = {
  "mill-sale-return": takeBack,
  "mill-trip-assign": assign,
  "mill-trip-spares": spares,
  "mill-trip-load": load,
  "mill-trip-driver-out": readings("out"),
  "mill-trip-driver-in": readings("in"),
  "mill-trip-count": count,
  "mill-trip-settle": settle,
  "mill-trip-cancel": cancel,
  "mill-trip-confirm": confirm,
};
