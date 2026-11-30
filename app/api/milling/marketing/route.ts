import { millRoute } from "@/lib/milling/api";
import { marketingBoard } from "@/lib/milling/distribution/desk";
import { orderActor } from "@/lib/milling/distribution/order-many";
import { prisma } from "@/lib/prisma";

/** Marketing's own board: the buyers it brought in and how its orders are going. */
export const GET = millRoute("order.log", async (context) => marketingBoard(prisma, orderActor(context)));
