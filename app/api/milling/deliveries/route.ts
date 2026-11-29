import { z } from "zod";

import { millRoute, readBody } from "@/lib/milling/api";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { planTrip, tripScope } from "@/lib/milling/distribution/trips-flow";
import { prisma } from "@/lib/prisma";

/** Trips by status (`?status=` one or several, comma separated) that the person may see. */
export const GET = millRoute(null, async (context, request) => {
  const status = new URL(request.url).searchParams.get("status");
  const rows = await prisma.millingDelivery.findMany({
    where: { companyId: context.companyId, ...tripScope(orderActor(context)), ...(status ? { status: { in: status.split(",") } } : {}) },
    orderBy: [{ dispatchDate: "desc" }, { createdAt: "desc" }],
    take: 200,
    select: { id: true, code: true, status: true, dispatchDate: true, vehicleId: true, routeId: true, driverId: true, salesRepId: true, driverOutAt: true, driverInAt: true },
  });
  return { rows };
});

const body = z.object({
  vehicleId: z.string().uuid("Choose the truck."),
  driverId: z.string().uuid().nullable().optional(),
  salesRepId: z.string().uuid().nullable().optional(),
  routeId: z.string().uuid().nullable().optional(),
  dispatchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the dispatch date."),
  storeLocationId: z.string().uuid().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

/** The manager plans a trip: a driver, a sales rep, or both. */
export const POST = millRoute("delivery.manage", async (context, request) => planTrip(prisma, { actor: orderActor(context), ...(await readBody(request, body)) }));
