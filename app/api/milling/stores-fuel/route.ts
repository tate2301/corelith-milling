import { millRoute } from "@/lib/milling/api";
import { postCoreFuelIssues } from "@/lib/milling/books/core-fuel";
import { prisma } from "@/lib/prisma";

/** Accounting puts right the fuel issued in core's Stores: by the machine in Books, and off the lots. Safe to run any time. */
export const POST = millRoute("cost.set", async ({ companyId, userId }) => postCoreFuelIssues(prisma, { companyId, userId }));
