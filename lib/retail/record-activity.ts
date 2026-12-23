import { prisma } from "@/lib/prisma";
import { activityWords, type ActivityTone } from "@/lib/retail/activity-words";
import type { FeatureListGrant } from "@/lib/reports/types";
import type { RetailAction, RetailResource } from "@/lib/retail/permission-matrix";

/**
 * A record's Activity tab (W-60, 00-foundations 4.5 and 5.6.8): the audit
 * chain read back for one entity, newest first, each event in words.
 *
 * Each record type registers the read check of its record and how to tell
 * the record is this company's. A type may also name the rows that hang off
 * it (a shift's sales and cash movements), whose events are part of its
 * story; they are read by id, so the `(companyId, entityType, entityId,
 * createdAt)` index serves every query. Area specs add their types here.
 */

type Related = Array<{ entityType: string; ids: string[] }>;

export type RecordActivityType = {
  /** Reading the record itself. Activity also needs `retail.activity` `view`. */
  read: [RetailResource, RetailAction] | FeatureListGrant;
  exists(companyId: string, id: string): Promise<boolean>;
  related?(companyId: string, id: string): Promise<Related>;
};

const RECORD_TYPES: Record<string, RecordActivityType> = {
  RetailShift: {
    read: ["retail.cash-control", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailShift.findFirst({ where: { id, companyId }, select: { id: true } })),
    related: async (companyId, id) => {
      const [sales, movements] = await Promise.all([
        prisma.retailSale.findMany({ where: { companyId, shiftId: id }, select: { id: true } }),
        prisma.retailCashMovement.findMany({ where: { companyId, shiftId: id }, select: { id: true } }),
      ]);
      return [
        { entityType: "RetailSale", ids: sales.map((row) => row.id) },
        { entityType: "RetailCashMovement", ids: movements.map((row) => row.id) },
      ];
    },
  },
  /** A sale, with the refunds and the void rung against it. */
  RetailSale: {
    read: ["retail.sell", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailSale.findFirst({ where: { id, companyId, saleType: { not: "VOID" } }, select: { id: true } })),
    related: async (companyId, id) => [
      {
        entityType: "RetailSale",
        ids: (await prisma.retailSale.findMany({ where: { companyId, sourceSaleId: id }, select: { id: true } })).map((row) => row.id),
      },
    ],
  },
  Product: {
    read: ["retail.catalog", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.product.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
  RetailStockTransfer: {
    read: ["retail.transfers", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailStockTransfer.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
  RetailStockCount: {
    read: ["retail.counts", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailStockCount.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
  RetailBundle: {
    read: ["retail.promotions", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailBundle.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
  RetailPromotion: {
    read: ["retail.promotions", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailPromotion.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
  RetailVoucher: {
    read: ["retail.promotions", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailVoucher.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
  Customer: {
    read: ["retail.customers", "view"],
    exists: async (companyId, id) => Boolean(await prisma.customer.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
  // An order's story includes its deliveries ("Received GRN-0002, 300 units").
  RetailPurchaseOrder: {
    read: ["retail.purchasing", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailPurchaseOrder.findFirst({ where: { id, companyId }, select: { id: true } })),
    related: async (companyId, id) => [
      {
        entityType: "RetailGoodsReceipt",
        ids: (await prisma.retailGoodsReceipt.findMany({ where: { companyId, purchaseOrderId: id }, select: { id: true } })).map((row) => row.id),
      },
    ],
  },
  // A delivery's story: counted, checked and posted, values changed on its rail.
  RetailGoodsReceipt: {
    read: ["retail.purchasing", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.retailGoodsReceipt.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
  // A shop's requisition; Activity is for those who read every one (owner, manager, bookkeeper).
  CrmRequisition: {
    read: ["retail.requisitions", "view"],
    exists: async (companyId, id) =>
      Boolean(await prisma.crmRequisition.findFirst({ where: { id, companyId, siteId: { not: null } }, select: { id: true } })),
  },
  Vendor: {
    read: ["retail.suppliers", "view"],
    exists: async (companyId, id) => Boolean(await prisma.vendor.findFirst({ where: { id, companyId }, select: { id: true } })),
  },
};

export function recordActivityType(type: string): RecordActivityType | null {
  return Object.prototype.hasOwnProperty.call(RECORD_TYPES, type) ? RECORD_TYPES[type]! : null;
}

export type ActivityRow = {
  id: string;
  at: string;
  actor: { id: string | null; name: string };
  what: string;
  tone: ActivityTone;
  reason: string | null;
};

export type ActivityPage = { total: number; rows: ActivityRow[] };

/** One page of a record's events, newest first. */
export async function readRecordActivity(
  companyId: string,
  type: string,
  id: string,
  spec: RecordActivityType,
  { page, size, seeCost = true }: { page: number; size: number; seeCost?: boolean },
): Promise<ActivityPage> {
  const related = (await spec.related?.(companyId, id)) ?? [];
  const where = {
    companyId,
    OR: [
      { entityType: type, entityId: id },
      ...related
        .filter((entry) => entry.ids.length > 0)
        .map((entry) => ({ entityType: entry.entityType, entityId: { in: entry.ids } })),
    ],
  };
  const [total, events] = await Promise.all([
    prisma.platformAuditEvent.count({ where }),
    prisma.platformAuditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * size,
      take: size,
      select: { id: true, createdAt: true, actor: true, eventType: true, reason: true, payloadJson: true },
    }),
  ]);

  const payloads = events.map((event) => {
    try {
      return event.payloadJson ? (JSON.parse(event.payloadJson) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  });

  // Names the event did not carry, by the actor's id.
  const missing = [
    ...new Set(
      events
        .filter((event, index) => event.actor && !payloads[index]!.actorName)
        .map((event) => event.actor as string),
    ),
  ];
  const users = missing.length
    ? await prisma.user.findMany({ where: { id: { in: missing } }, select: { id: true, name: true } })
    : [];
  const names = new Map(users.map((user) => [user.id, user.name]));

  return {
    total,
    rows: events.map((event, index) => {
      const payload = payloads[index]!;
      const words = activityWords(event.eventType, payload, { seeCost });
      const carried = typeof payload.actorName === "string" && payload.actorName ? payload.actorName : null;
      const name = event.actor ? (carried ?? names.get(event.actor) ?? "Someone") : "Automatic";
      return {
        id: event.id,
        at: event.createdAt.toISOString(),
        actor: { id: event.actor, name },
        what: words.what,
        tone: words.tone,
        reason: event.reason,
      };
    }),
  };
}
