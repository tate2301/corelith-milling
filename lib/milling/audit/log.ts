import type { PrismaClient } from "@prisma/client";

import { shortDeviceId } from "./device-label";

/**
 * The audit log (Grandmeal spec, Audit trail), read from core's hash-chained
 * `PlatformAuditEvent`: the mill's own events (`milling.*`) and Books'
 * (`books.*`, `accounting.*`), newest first, each with who, when, what, the
 * record and its details in plain words. Nothing here writes: events are
 * appended by the services that make each change, and none is ever edited.
 */

type Db = PrismaClient;
const ZONE = "Africa/Harare";
const LIMIT = 2000;

/** Where a record opens, by its type. */
const OPENS: Record<string, (id: string) => string> = {
  MillingDelivery: (id) => `/milling/deliveries/${id}`,
  MillingIntake: (id) => `/milling/intake/${id}`,
  MillingBatch: (id) => `/milling/production/${id}`,
  MillingLot: (id) => `/milling/quality/${id}`,
};

const RECORD_WORDS: Record<string, string> = {
  MillingDelivery: "Trip",
  MillingTripDelivery: "Delivery",
  MillingCustomerOrder: "Order",
  MillingSale: "Bag sale",
  MillingSaleReturn: "Bags given back",
  MillingIntake: "Intake",
  MillingLot: "Lot",
  MillingBatch: "Mill batch",
  MillingProductionRun: "Production run",
  MillingPackRun: "Packing",
  MillingStockCount: "Count",
  MillingVoucher: "Voucher",
  MillingSeller: "Seller",
  MillingSellerTrip: "Seller trip",
  MillingOpeningStock: "Opening stock",
  MillingShift: "Shift",
  Equipment: "Machine",
  Product: "Product",
  Customer: "Customer",
  User: "Person",
};

type Area = "MONEY" | "STOCK" | "SALES" | "OTHER";
const AREA_WORDS: Record<Area, string> = { MONEY: "Money", STOCK: "Stock", SALES: "Sales and trips", OTHER: "Other" };

function areaOf(eventType: string): Area {
  if (/^(books|accounting)\./.test(eventType) || /posted|payment|credit|cost-treatment|commission|voucher|billed|settled/.test(eventType)) return "MONEY";
  if (/trip|delivery|order|sale|route|customer|gate/.test(eventType)) return "SALES";
  if (/lot|stock|intake|count|run|batch|pack|fuel|opening|qc|test/.test(eventType)) return "STOCK";
  return "OTHER";
}

/** "milling.trip-delivery.complete" → "Trip delivery complete". */
export function eventWords(eventType: string): string {
  const parts = eventType.split(".").slice(1).join(" ").replace(/[-_]/g, " ").trim();
  const text = parts || eventType;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const plain = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** The payload's figures and names on one line; ids and nested lists are left to the record. */
export function detailsOf(payloadJson: string | null, reason: string | null): string {
  const bits: string[] = [];
  if (payloadJson) {
    try {
      const payload = JSON.parse(payloadJson) as Record<string, unknown>;
      for (const [key, value] of Object.entries(payload)) {
        if (value === null || value === undefined || value === "" || /id$/i.test(key)) continue;
        // An id means nothing to a reader; the record it names is in the Record column.
        if (typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(value)) continue;
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") bits.push(`${plain(key)} ${String(value)}`);
        if (bits.length >= 5) break;
      }
    } catch {
      // A payload that is not JSON is shown as nothing; the event itself still stands.
    }
  }
  if (reason) bits.unshift(reason);
  return bits.join(" · ");
}

/** A device new to its person: first seen less than a day before the event. */
const NEW_WITHIN_MS = 24 * 60 * 60 * 1000;
const UNKNOWN_DEVICE = "Unknown device";

type Device = { id: string | null; label: string | null; ip: string | null };

/** The device an event's payload records (`writeMillAuditEvent`), or nothing for an event written without one. */
export function deviceOf(payloadJson: string | null): Device | null {
  if (!payloadJson) return null;
  try {
    const device = (JSON.parse(payloadJson) as { device?: unknown }).device;
    if (!device || typeof device !== "object") return null;
    const { id, label, ip } = device as Record<string, unknown>;
    return { id: typeof id === "string" ? id : null, label: typeof label === "string" ? label : null, ip: typeof ip === "string" ? ip : null };
  } catch {
    return null;
  }
}

/** "Chrome on Android phone · 3f9a1c": the label and the id's first characters. */
export function deviceWords(device: Device | null): string {
  if (!device) return UNKNOWN_DEVICE;
  const label = device.label ?? UNKNOWN_DEVICE;
  return device.id ? `${label} · ${shortDeviceId(device.id)}` : label;
}

export async function auditLog(db: Db, companyId: string) {
  const events = await db.platformAuditEvent.findMany({
    where: { companyId, OR: [{ eventType: { startsWith: "milling." } }, { eventType: { startsWith: "books." } }, { eventType: { startsWith: "accounting." } }] },
    orderBy: { createdAt: "desc" },
    take: LIMIT,
    select: { id: true, actor: true, eventType: true, entityType: true, entityId: true, reason: true, payloadJson: true, createdAt: true },
  });
  const actors = [...new Set(events.map((event) => event.actor).filter((id): id is string => Boolean(id)))];
  const users = actors.length ? await db.user.findMany({ where: { id: { in: actors } }, select: { id: true, name: true } }) : [];
  const devices = events.map((event) => deviceOf(event.payloadJson));
  const visitorIds = [...new Set(devices.map((device) => device?.id).filter((id): id is string => Boolean(id)))];
  const sightings = visitorIds.length ? await db.millingDevice.findMany({ where: { companyId, visitorId: { in: visitorIds } }, select: { userId: true, visitorId: true, firstSeen: true } }) : [];
  return events.map((event, index) => {
    const area = areaOf(event.eventType);
    const device = devices[index] ?? null;
    const sighting = device?.id ? sightings.find((row) => row.visitorId === device.id && row.userId === event.actor) : undefined;
    const newDevice = Boolean(sighting && event.createdAt.getTime() - sighting.firstSeen.getTime() < NEW_WITHIN_MS);
    return {
      id: event.id,
      at: event.createdAt.toISOString(),
      // The mill's day, for the date filter, which compares days.
      date: event.createdAt.toLocaleDateString("en-CA", { timeZone: ZONE }),
      when: event.createdAt.toLocaleString("en-GB", { timeZone: ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
      who: users.find((user) => user.id === event.actor)?.name ?? (event.actor ? "Someone no longer here" : "The system"),
      what: eventWords(event.eventType),
      eventType: event.eventType,
      record: event.entityType ? (RECORD_WORDS[event.entityType] ?? event.entityType.replace(/^Milling/, "")) : "",
      details: detailsOf(event.payloadJson, event.reason),
      device: deviceWords(device),
      deviceId: device?.id ?? null,
      deviceNew: newDevice ? "New device" : null,
      ip: device?.ip ?? null,
      area: AREA_WORDS[area],
      areaKey: area,
      href: event.entityType && event.entityId && OPENS[event.entityType] ? OPENS[event.entityType]!(event.entityId) : "/milling/audit",
    };
  });
}
