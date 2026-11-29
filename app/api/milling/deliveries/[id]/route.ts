import { millRoute } from "@/lib/milling/api";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { tripView } from "@/lib/milling/distribution/trip-view";
import { prisma } from "@/lib/prisma";

/** One trip as the person may see it: a driver or rep their own; the manager, stores, security and accounting any. */
export const GET = millRoute<{ id: string }>(null, async (context, _request, { id }) => tripView(prisma, orderActor(context), id));
