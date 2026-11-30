import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse } from "@/lib/api-response";
import { millRoute, readBody } from "@/lib/milling/api";
import { postMissingSettlement, postTripDamage } from "@/lib/milling/books/stock-postings";
import { postRouteSale, postTripDelivery } from "@/lib/milling/books/trip-sales";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { closeTrip, countBack, settleMissing, SETTLEMENTS } from "@/lib/milling/distribution/trip-close";
import { addRouteCustomer, deliverOnTrip, ROUTE_PAYMENTS, routeSale, SHORT_ACTIONS } from "@/lib/milling/distribution/trip-route";
import {
  approveGateIn,
  approveGateOut,
  assignOrderToTrip,
  cancelTrip,
  loadTrip,
  recordDriverIn,
  recordDriverOut,
  removeTripDelivery,
  reopenLoad,
  setTripSpares,
} from "@/lib/milling/distribution/trips-flow";
import { notifyMill } from "@/lib/milling/notify";
import { prisma } from "@/lib/prisma";

const id = z.string().uuid();
const num = z.preprocess((value) => (value === "" || value === undefined ? null : value), z.coerce.number().nullable().optional());
const reading = z.object({ fuelLitres: z.coerce.number().min(0, "Litres in the tank."), odometer: z.coerce.number().min(0, "The odometer, in kilometres.") });
const lines = z.array(z.object({ productId: id, bags: z.coerce.number().int().min(0) }));

const schemas = {
  assign: z.object({ orderId: id }),
  remove: z.object({ deliveryId: id }),
  spares: z.object({ spares: lines }),
  load: z.object({ batches: z.array(z.object({ productId: id, lotId: id, bags: z.coerce.number().int().positive() })).min(1, "Enter the batches loaded.") }),
  reading,
  reason: z.object({ reason: z.string().trim().min(3, "Say why.").max(2000) }),
  deliver: z.object({
    deliveryId: id,
    lines: z.array(z.object({ lineId: id, deliveredBags: z.coerce.number().int().min(0) })),
    payment: z.enum(ROUTE_PAYMENTS),
    paidAmount: num,
    shortAction: z.enum(SHORT_ACTIONS).nullable().optional(),
    receivedBy: z.string().max(200).nullable().optional(),
    photoUrl: z.string().max(500).nullable().optional(),
    latitude: num,
    longitude: num,
    clientRequestId: z.string().max(100).nullable().optional(),
  }),
  sell: z.object({
    customerId: id.nullable().optional(),
    newCustomer: z.object({ name: z.string().trim().min(2, "Name the new customer."), phone: z.string().max(40).nullable().optional(), latitude: num, longitude: num }).nullable().optional(),
    lines,
    payment: z.enum(ROUTE_PAYMENTS),
    voucherId: id.nullable().optional(),
    clientRequestId: z.string().max(100).nullable().optional(),
  }),
  customer: z.object({ name: z.string().trim().min(2, "Name the new customer."), phone: z.string().max(40).nullable().optional(), latitude: num, longitude: num }),
  count: z.object({ batches: z.array(z.object({ lineId: id, returnedBags: z.coerce.number().int().min(0), damagedBags: z.coerce.number().int().min(0), damageReason: z.string().max(500).nullable().optional() })) }),
  settle: z.object({ lineId: id, settlement: z.enum(SETTLEMENTS), note: z.string().trim().min(3, "Say how it was settled.").max(500) }),
};

/**
 * A trip's steps, each by the person the spec names; every service checks who
 * may. assign · remove · spares · load · reopen · driver-out · gate-out ·
 * deliver · sell · customer · driver-in · gate-in · count · settle · close · cancel
 */
export const POST = millRoute<{ id: string; action: string }>(null, async (context, request, { id: tripId, action }) => {
  const actor = orderActor(context);
  const base = { actor, tripId };
  switch (action) {
    case "assign":
      return assignOrderToTrip(prisma, { ...base, ...(await readBody(request, schemas.assign)) });
    case "remove":
      return removeTripDelivery(prisma, { ...base, ...(await readBody(request, schemas.remove)) });
    case "spares":
      return setTripSpares(prisma, { ...base, ...(await readBody(request, schemas.spares)) });
    case "load":
      return loadTrip(prisma, { ...base, ...(await readBody(request, schemas.load)) });
    case "reopen":
      return reopenLoad(prisma, base);
    case "driver-out": {
      const trip = await recordDriverOut(prisma, { ...base, ...(await readBody(request, schemas.reading)) });
      await notifyMill(prisma, { companyId: actor.companyId, to: "gate.approve", actorId: actor.userId, title: `${trip.code} is at the gate`, summary: "The driver has recorded fuel and odometer out. Check the truck and approve it.", viewPath: "/milling/gate", entityId: trip.id });
      return trip;
    }
    case "gate-out": {
      const trip = await approveGateOut(prisma, base);
      const to = [trip.driverId, trip.salesRepId].filter((value): value is string => Boolean(value));
      if (to.length) await notifyMill(prisma, { companyId: actor.companyId, to, actorId: actor.userId, title: `${trip.code} is out`, summary: "Security cleared the truck. Deliveries and spare bags are on the rep's terminal.", viewPath: "/milling/rep", entityId: trip.id });
      return trip;
    }
    case "deliver": {
      const delivery = await deliverOnTrip(prisma, { ...base, ...(await readBody(request, schemas.deliver)) });
      // Sold in Books at once; a posting that fails waits on Awaiting close for accounting.
      await postTripDelivery(prisma, { companyId: actor.companyId, userId: actor.userId, deliveryId: delivery.id }).catch(() => undefined);
      return delivery;
    }
    case "sell": {
      const sale = await routeSale(prisma, { ...base, ...(await readBody(request, schemas.sell)) });
      await postRouteSale(prisma, { companyId: actor.companyId, userId: actor.userId, saleId: sale.id }).catch(() => undefined);
      return sale;
    }
    case "customer":
      return addRouteCustomer(prisma, { ...base, ...(await readBody(request, schemas.customer)) });
    case "driver-in": {
      const trip = await recordDriverIn(prisma, { ...base, ...(await readBody(request, schemas.reading)) });
      await notifyMill(prisma, { companyId: actor.companyId, to: "gate.approve", actorId: actor.userId, title: `${trip.code} is back at the gate`, summary: "The driver has recorded fuel and odometer in. Approve the return.", viewPath: "/milling/gate", entityId: trip.id });
      return trip;
    }
    case "gate-in": {
      const trip = await approveGateIn(prisma, base);
      await notifyMill(prisma, { companyId: actor.companyId, to: "stock.move", actorId: actor.userId, title: `${trip.code} is back`, summary: "Count the bags back by batch.", viewPath: `/milling/deliveries/${trip.id}`, entityId: trip.id });
      return trip;
    }
    case "count": {
      const trip = await countBack(prisma, { ...base, ...(await readBody(request, schemas.count)) });
      // Damaged bags are written off in Books at cost; a posting that fails waits under Needs posting.
      await postTripDamage(prisma, { companyId: actor.companyId, userId: actor.userId, tripId: base.tripId }).catch(() => undefined);
      return trip;
    }
    case "settle": {
      const line = await settleMissing(prisma, { actor, ...(await readBody(request, schemas.settle)) });
      await postMissingSettlement(prisma, { companyId: actor.companyId, userId: actor.userId, lineId: line.id }).catch(() => undefined);
      return line;
    }
    case "close":
      return closeTrip(prisma, base);
    case "cancel":
      return cancelTrip(prisma, { ...base, ...(await readBody(request, schemas.reason)) });
    default:
      return errorResponse("No such action.", 404) as NextResponse;
  }
});
