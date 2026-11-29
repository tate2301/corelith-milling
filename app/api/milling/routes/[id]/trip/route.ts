import { z } from "zod";

import { millRoute, readBody } from "@/lib/milling/api";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { planRouteTrip } from "@/lib/milling/distribution/trips";
import { prisma } from "@/lib/prisma";

const body = z.object({
  vehicleId: z.string().uuid().nullable().optional(),
  driverId: z.string().uuid().nullable().optional(),
  salesRepId: z.string().uuid().nullable().optional(),
  dispatchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the dispatch date."),
});

/** The manager plans a trip on this route: its usual truck and rep unless others are chosen. */
export const POST = millRoute<{ id: string }>("delivery.manage", async (context, request, { id }) => planRouteTrip(prisma, { actor: orderActor(context), routeId: id, ...(await readBody(request, body)) }));
