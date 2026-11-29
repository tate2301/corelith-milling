import { millRoute } from "@/lib/milling/api";
import { salesDesk } from "@/lib/milling/distribution/desk";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { prisma } from "@/lib/prisma";

/** The accountant's and managers' sales desk: orders to assign and each rep's load. */
export const GET = millRoute("order.assign", async (context) => salesDesk(prisma, orderActor(context)));
