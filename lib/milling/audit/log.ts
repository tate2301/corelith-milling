import type { PrismaClient } from "@prisma/client";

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

export async function auditLog(db: Db, companyId: string) {
  const events = await db.platformAuditEvent.findMany({
    where: { companyId, OR: [{ eventType: { startsWith: "milling." } }, { eventType: { startsWith: "books." } }, { eventType: { startsWith: "accounting." } }] },
    orderBy: { createdAt: "desc" },
    take: LIMIT,
    select: { id: true, actor: true, eventType: true, entityType: true, entityId: true, reason: true, payloadJson: true, createdAt: true },
  });
  const actors = [...new Set(events.map((event) => event.actor).filter((id): id is string => Boolean(id)))];
  const users = actors.length ? await db.user.findMany({ where: { id: { in: actors } }, select: { id: true, name: true } }) : [];
  return events.map((event) => {
    const area = areaOf(event.eventType);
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
      area: AREA_WORDS[area],
      areaKey: area,
      href: event.entityType && event.entityId && OPENS[event.entityType] ? OPENS[event.entityType]!(event.entityId) : "/milling/audit",
    };
  });
}
