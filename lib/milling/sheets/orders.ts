import { z } from "zod";

import type { MillLookups } from "@/components/milling/mill-ui";
import { fetchJson } from "@/lib/api-client";
import type { SheetKind, SheetValues } from "@/lib/workspace/sheet-kind";

import { idOf, labels, numberOf, text } from "./choices";
import { decidedWords, someRefused } from "./plans";
import { slotFields, slotItems, type Slot } from "./slots";

/**
 * The order pipeline's sheets (Grandmeal spec, Stage 2): marketing logs an
 * order; the accountant or a manager assigns a rep; the rep cancels or applies the
 * customer's voucher to a line; a rep issues a customer's voucher.
 */

const PRODUCT_SLOTS = 16;
const NEW_CUSTOMER = "New customer";
const IN_BAGS = "Bags";
const IN_TONNES = "Tonnes";
const whole = z.string().regex(/^\d+$/, "A whole number of bags.");
const tonnes = z.string().regex(/^\d+(\.\d{1,3})?$/, "Tonnes, to three places.");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Harare", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const ids = (ctx: { params: URLSearchParams; id?: string | null }) => (ctx.params.get("ids") ?? ctx.id ?? "").split(",").filter(Boolean);

/** Bags in `t` tonnes of a bag of `netKg`, when it is whole. */
function bagsOf(t: number, netKg: number | null | undefined): number | null {
  if (!netKg || netKg <= 0) return null;
  const bags = (t * 1000) / netKg;
  return Number.isInteger(Math.round(bags * 1000) / 1000) ? Math.round(bags) : null;
}

function orderLines(values: SheetValues) {
  const inTonnes = values.unit === IN_TONNES;
  return slotItems(values, "products").flatMap((product, index) => {
    const amount = numberOf(values[`qty${index}`]);
    if (!amount || amount <= 0) return [];
    return [inTonnes ? { productId: product.id, tonnes: amount } : { productId: product.id, bags: amount }];
  });
}

/** Log an order (marketing): the customer, existing or new, products in bags or tonnes, and the date wanted. */
const orderNew: SheetKind = {
  title: "Log an order",
  sub: "It lands as Pending. The accountant or a manager assigns it to a sales rep, who confirms it with the customer.",
  wide: true,
  cur: "US$",
  load: async () => {
    const lookups = await fetchJson<MillLookups>("/api/milling/lookups");
    const products: Slot[] = lookups.products
      .filter((product) => product.unit === "BAG")
      .slice(0, PRODUCT_SLOTS)
      .map((product) => ({ id: product.id, name: product.name, sub: [product.netWeightKg ? `${product.netWeightKg} kg` : null, product.standardPrice > 0 ? `${product.standardPrice.toFixed(2)} a bag` : "no price set"].filter(Boolean).join(" · ") }));
    return {
      _customer: lookups.customers.map((row) => ({ id: row.id, label: row.name })),
      _destination: lookups.destinations.map((row) => ({ id: row.id, label: row.name })),
      _products: products,
      _net: Object.fromEntries(lookups.products.map((product) => [product.id, product.netWeightKg])),
      _price: Object.fromEntries(lookups.products.map((product) => [product.id, product.standardPrice])),
      customer: NEW_CUSTOMER,
      destination: "Collected",
      unit: IN_BAGS,
    };
  },
  sections: [
    {
      fields: [
        // A new buyer first: marketing mostly logs buyers it has just found.
        { id: "customer", t: "text", l: "Customer", o: (values) => [NEW_CUSTOMER, ...labels(values, "customer")], needed: "Choose the customer, or add a new one." },
        { id: "newName", t: "text", l: "Business or buyer's name", show: (values) => values.customer === NEW_CUSTOMER, needed: "Name the new customer." },
        { id: "newContact", t: "text", l: "Contact person", half: true, opt: true, show: (values) => values.customer === NEW_CUSTOMER },
        { id: "newPhone", t: "text", l: "Phone", half: true, opt: true, show: (values) => values.customer === NEW_CUSTOMER, h: "A number the rep can call." },
        { id: "newEmail", t: "text", l: "Email", half: true, opt: true, show: (values) => values.customer === NEW_CUSTOMER },
        { id: "newArea", t: "text", l: "Town or area", half: true, opt: true, show: (values) => values.customer === NEW_CUSTOMER },
        { id: "newAddress", t: "text", l: "Address or where to find them", opt: true, show: (values) => values.customer === NEW_CUSTOMER },
        { id: "destination", t: "text", l: "Deliver to", half: true, o: (values) => ["Collected", ...labels(values, "destination")] },
        { id: "wanted", t: "date", l: "Wanted by", half: true, opt: true, earliest: "today", clearable: true },
      ],
    },
    {
      title: "What they want",
      fields: [
        { id: "unit", t: "seg", l: "Order in", o: [IN_BAGS, IN_TONNES], h: (values) => (values.unit === IN_TONNES ? "1 t is 200 bags of 5 kg, 100 of 10 kg, 50 of 20 kg or 20 of 50 kg." : "") },
        ...slotFields("products", PRODUCT_SLOTS, (index, item) => [
          {
            id: `qty${index}`,
            t: "text" as const,
            l: "",
            lw: (values: SheetValues) => `${item(values)?.name ?? ""}`,
            mono: true,
            right: true,
            inputMode: "decimal" as const,
            opt: true,
            optQuiet: true,
            p: "0",
            schema: z.string().refine((value) => !value || whole.safeParse(value).success || tonnes.safeParse(value).success, "A number."),
            h: (values: SheetValues) => {
              const product = item(values);
              if (!product) return "";
              const price = ((values._price as Record<string, number> | undefined) ?? {})[product.id] ?? 0;
              const priced = price > 0 ? `${price.toFixed(2)} a bag` : "no price set";
              if (values.unit !== IN_TONNES) return priced;
              const t = numberOf(values[`qty${index}`]);
              if (!t) return priced;
              const bags = bagsOf(t, ((values._net as Record<string, number | null> | undefined) ?? {})[product.id]);
              return bags === null ? "Not a whole number of bags." : `${bags.toLocaleString("en-GB")} bags · ${priced}`;
            },
          },
        ]),
      ],
    },
  ],
  note: (values) => {
    const price = (values._price as Record<string, number> | undefined) ?? {};
    const net = (values._net as Record<string, number | null> | undefined) ?? {};
    const rows = slotItems(values, "products").flatMap((product, index) => {
      const amount = numberOf(values[`qty${index}`]);
      if (!amount || amount <= 0) return [];
      const bags = values.unit === IN_TONNES ? bagsOf(amount, net[product.id]) : amount;
      return [{ name: product.name, bags, price: price[product.id] ?? 0 }];
    });
    if (!rows.length) return "The quotation is priced from the system's prices when you log the order.";
    const unpriced = rows.filter((row) => row.price <= 0);
    if (unpriced.length) return `No price is set for ${unpriced.map((row) => row.name).join(", ")}: ask accounting to set it, or the order cannot be quoted.`;
    const total = rows.reduce((sum, row) => sum + (row.bags ?? 0) * row.price, 0);
    return `Quotation total ${total.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} US dollars, for you to send to the buyer as a PDF.`;
  },
  primary: "Log order",
  primaryDisabled: (values) => !orderLines(values).length,
  done: (result) => {
    const order = result as { code?: string; quotation?: { number: string; total: number } | null; quoteIssue?: string | null } | null;
    const code = String(order?.code ?? "Order");
    if (order?.quotation) return `${code} logged. Quotation ${order.quotation.number} for ${order.quotation.total.toFixed(2)} US dollars is ready to send.`;
    return order?.quoteIssue ? `${code} logged, but no quotation: ${order.quoteIssue}` : `${code} logged as Pending`;
  },
  // The quotation PDF opens as soon as the order is saved, to download and send to the buyer.
  newTab: { when: () => true, href: (result) => (result as { quotation?: { pdf: string } | null } | null)?.quotation?.pdf ?? null },
  submit: (values) => ({
    method: "POST",
    url: "/api/milling/customer-orders",
    body: {
      customerId: values.customer === NEW_CUSTOMER ? null : idOf(values, "customer"),
      newCustomer:
        values.customer === NEW_CUSTOMER
          ? { name: text(values.newName), phone: text(values.newPhone) || null, contactName: text(values.newContact) || null, email: text(values.newEmail) || null, area: text(values.newArea) || null, address: text(values.newAddress) || null }
          : null,
      destinationId: values.destination === "Collected" ? null : idOf(values, "destination"),
      requiredDate: values.wanted ?? null,
      lines: orderLines(values),
    },
  }),
  invalidate: [["list"], ["milling"]],
  requires: [["ext:milling", "order.log"]],
};

/** The accountant or a manager assigns the ticked orders to a sales rep and, if wanted, a driver. */
const orderAssign: SheetKind = {
  title: (ctx) => (ids(ctx).length === 1 ? "Assign a sales rep" : `Assign ${ids(ctx).length} orders to a rep`),
  sub: "The rep confirms each order with the customer and takes it through to delivery. A driver is optional: the rep may drive, or the buyer collect.",
  cur: "US$",
  load: async () => {
    const people = await fetchJson<{ rows: Array<{ id: string; name: string }>; drivers: Array<{ id: string; name: string }> }>("/api/milling/customer-orders/assign-many");
    // A select shows its first option; the value must be that option too, or one rep in the list can never be chosen.
    return { _rep: people.rows.map((row) => ({ id: row.id, label: row.name })), rep: people.rows[0]?.name ?? "", _driver: people.drivers.map((row) => ({ id: row.id, label: row.name })), driver: "None" };
  },
  sections: [
    {
      fields: [
        { id: "rep", t: "text", l: "Sales rep", half: true, o: (values) => labels(values, "rep"), needed: "Choose the sales rep.", h: (values) => (labels(values, "rep").length ? "" : "Only people with a sign-in in the Sales rep group appear here. Add the person in Who does what (Add a person, tick Sales rep); an HR employee record alone is not enough.") },
        { id: "driver", t: "text", l: "Driver", half: true, opt: true, o: (values) => labels(values, "driver", true) },
      ],
    },
  ],
  note: "",
  primary: "Assign",
  secondary: "Cancel",
  done: (result) => decidedWords(result, "assigned"),
  doneWarn: (result) => someRefused(result),
  submit: (values, ctx) => ({ method: "POST", url: "/api/milling/customer-orders/assign-many", body: { ids: ids(ctx), salesRepId: idOf(values, "rep"), driverId: idOf(values, "driver") } }),
  invalidate: [["list"], ["milling"]],
  requires: [["ext:milling", "order.assign"]],
};

const orderCancel: SheetKind = {
  title: (ctx) => (ids(ctx).length === 1 ? "Cancel the order" : `Cancel ${ids(ctx).length} orders`),
  sub: "Bags kept for them go back to the store.",
  cur: "US$",
  sections: [{ fields: [{ id: "reason", t: "area", l: "Why", rows: 3, needed: "Say why the order is cancelled.", schema: z.string().trim().min(3, "Say why the order is cancelled.").max(2000) }] }],
  note: "",
  primary: "Cancel orders",
  primaryTone: "danger",
  secondary: "Keep them",
  done: (result) => decidedWords(result, "cancelled"),
  doneWarn: (result) => someRefused(result),
  submit: (values, ctx) => ({ method: "POST", url: "/api/milling/customer-orders/cancel-many", body: { ids: ids(ctx), reason: text(values.reason) } }),
  invalidate: [["list"], ["milling"]],
  requires: [["ext:milling", "order.work"]],
};

type OrderDetail = {
  code: string;
  customerId: string;
  customer: string;
  lines: Array<{ id: string; product: string; bags: number; voucherId: string | null }>;
  voucher: { id: string; code: string; words: string } | null;
};

/** The rep applies the customer's live voucher to one line of an order. */
const orderVoucher: SheetKind = {
  title: (_ctx, values) => `Apply a voucher to ${String(values._code ?? "the order")}`,
  sub: (_ctx, values) => {
    const voucher = values._voucher as OrderDetail["voucher"] | undefined;
    return voucher ? `${voucher.code}: ${voucher.words}. It comes off one line.` : `${String(values._customer ?? "This customer")} has no live voucher.`;
  },
  cur: "US$",
  load: async (ctx) => {
    const order = await fetchJson<OrderDetail>(`/api/milling/customer-orders/${ctx.id}`);
    const open = order.lines.filter((line) => !line.voucherId);
    return { _code: order.code, _customer: order.customer, _voucher: order.voucher, _line: open.map((line) => ({ id: line.id, label: `${line.product} · ${line.bags} bags` })), line: open.length === 1 ? `${open[0]!.product} · ${open[0]!.bags} bags` : "" };
  },
  sections: [{ fields: [{ id: "line", t: "text", l: "Line", o: (values) => labels(values, "line"), needed: "Choose the line." }] }],
  note: "",
  primary: "Apply voucher",
  primaryDisabled: (values) => !values._voucher,
  secondary: "Cancel",
  done: () => "Voucher applied",
  submit: (values, ctx) => ({ method: "POST", url: `/api/milling/customer-orders/${ctx.id}/voucher`, body: { orderLineId: idOf(values, "line"), voucherId: (values._voucher as { id: string } | null)?.id ?? null } }),
  invalidate: [["list"], ["milling"]],
  requires: [["ext:milling", "order.work"]],
};

const KIND: Record<string, "PERCENT" | "PER_BAG" | "FIXED"> = { "% off": "PERCENT", "Off a bag": "PER_BAG", "Amount off": "FIXED" };

/** A rep issues a customer's voucher: one live voucher a customer. */
const voucherNew: SheetKind = {
  title: "Issue a voucher",
  sub: "One voucher a customer: a second waits until the first is used or has expired. It comes off one order or sale line.",
  cur: "US$",
  load: async (ctx) => {
    const lookups = await fetchJson<MillLookups>("/api/milling/lookups");
    const customers = lookups.customers.map((row) => ({ id: row.id, label: row.name }));
    // From an order's menu: its customer.
    const preset = ctx.params.get("customer") ?? (ctx.id ? (await fetchJson<OrderDetail>(`/api/milling/customer-orders/${ctx.id}`)).customerId : null);
    return { _customer: customers, customer: customers.find((row) => row.id === preset)?.label ?? "", kind: "% off", uses: "1", expires: today() };
  },
  sections: [
    {
      fields: [
        { id: "customer", t: "text", l: "Customer", o: (values) => labels(values, "customer"), needed: "Choose the customer." },
        { id: "kind", t: "seg", l: "Takes off", o: Object.keys(KIND) },
        {
          id: "value",
          t: "text",
          l: "Takes off",
          lw: (values) => (values.kind === "% off" ? "Percent" : values.kind === "Off a bag" ? "Dollars a bag" : "Dollars"),
          half: true,
          mono: true,
          right: true,
          inputMode: "decimal",
          schema: z.string().regex(/^\d+(\.\d{1,2})?$/, "A number, to the cent."),
          needed: "How much it takes off.",
        },
        { id: "uses", t: "text", l: "Uses", half: true, mono: true, right: true, inputMode: "numeric", schema: z.string().regex(/^[1-9]\d*$/, "At least once.") },
        { id: "expires", t: "date", l: "Expires", earliest: "today", needed: "When it expires." },
      ],
    },
  ],
  note: "",
  primary: "Issue voucher",
  done: (result) => `${String((result as { code?: string } | null)?.code ?? "Voucher")} issued`,
  submit: (values) => ({
    method: "POST",
    url: "/api/milling/vouchers",
    body: { customerId: idOf(values, "customer"), kind: KIND[String(values.kind)] ?? "PERCENT", value: numberOf(values.value), useLimit: numberOf(values.uses) ?? 1, expiresOn: values.expires },
  }),
  invalidate: [["list"], ["milling"]],
  requires: [["ext:milling", "voucher.issue"]],
};

export const ORDER_SHEETS: Record<string, SheetKind> = {
  "mill-order-new": orderNew,
  "mill-order-assign": orderAssign,
  "mill-order-cancel": orderCancel,
  "mill-order-voucher": orderVoucher,
  "mill-voucher-new": voucherNew,
};
