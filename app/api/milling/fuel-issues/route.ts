import { z } from "zod";

import { millRoute, readBody } from "@/lib/milling/api";
import { issueFuel } from "@/lib/milling/stock/fuel";
import { prisma } from "@/lib/prisma";

/** What can be issued: the machines, and the fuels with litres free in their lots. */
export const GET = millRoute("stock.move", async ({ companyId }) => {
  const [machines, fuelLines] = await Promise.all([
    prisma.equipment.findMany({ where: { site: { companyId }, isActive: true }, select: { id: true, equipmentCode: true, name: true, category: true }, orderBy: { equipmentCode: "asc" } }),
    prisma.inventoryItem.findMany({ where: { site: { companyId }, category: "FUEL", productId: { not: null } }, select: { productId: true, name: true } }),
  ]);
  const ids = [...new Set(fuelLines.map((line) => line.productId!))];
  const balances = await prisma.millingLotBalance.groupBy({ by: ["lotId"], where: { companyId, lot: { productId: { in: ids }, status: "AVAILABLE" } }, _sum: { quantity: true, reserved: true } });
  const lots = await prisma.millingLot.findMany({ where: { id: { in: balances.map((row) => row.lotId) } }, select: { id: true, productId: true } });
  const free = (productId: string) =>
    balances.filter((row) => lots.find((lot) => lot.id === row.lotId)?.productId === productId).reduce((sum, row) => sum + Number(row._sum.quantity ?? 0) - Number(row._sum.reserved ?? 0), 0);
  // What drinks fuel first: trucks, then generators, then the rest.
  const rank = (category: string) => (category === "VEHICLE" ? 0 : /GENERATOR|POWER/.test(category) ? 1 : 2);
  machines.sort((a, b) => rank(a.category) - rank(b.category) || a.equipmentCode.localeCompare(b.equipmentCode));
  return { machines, fuels: ids.map((id) => ({ id, name: fuelLines.find((line) => line.productId === id)!.name, litres: free(id) })) };
});

const body = z.object({
  equipmentId: z.string().uuid("Choose the machine."),
  productId: z.string().uuid("Choose the fuel."),
  litres: z.coerce.number().positive("Enter the litres issued."),
  meterReading: z.preprocess((value) => (value === "" || value === undefined ? null : value), z.coerce.number().min(0).nullable().optional()),
});

/** Stores issues fuel to a machine; Books takes it by the machine. */
export const POST = millRoute("stock.move", async ({ companyId, userId }, request) => issueFuel(prisma, { companyId, userId, ...(await readBody(request, body)) }));
