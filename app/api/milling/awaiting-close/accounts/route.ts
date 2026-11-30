import { millRoute } from "@/lib/milling/api";
import { prisma } from "@/lib/prisma";

/** The money accounts a payment can reach: bank, EcoCash, cash banked. */
export const GET = millRoute("money.view", async ({ companyId }) => ({
  accounts: await prisma.bankAccount.findMany({ where: { companyId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
}));
