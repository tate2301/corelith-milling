import type { PrismaClient } from "@prisma/client";

import { millRefusal } from "../errors";
import type { OrderActor } from "./customer-orders";
import { tripBalance } from "./trip-close";
import { sparesLeft } from "./trip-route";
import { freeLots, loadProposal, tripScope } from "./trips-flow";

type Db = PrismaClient;
const num = (value: { toNumber(): number } | null | undefined) => (value === null || value === undefined ? null : value.toNumber());

/**
 * One trip as the person may see it: its truck, driver, rep and route; its
 * deliveries in stop order; its spares and what is left of them; the batches
 * loaded and counted back; what stores should load while it is planned; its
 * balance once back; its exceptions.
 */
export async function tripView(db: Db, actor: OrderActor, tripId: string) {
  const trip = await db.millingDelivery.findFirst({
    where: { id: tripId, companyId: actor.companyId, ...tripScope(actor) },
    include: { lines: true, spares: true, deliveries: { include: { lines: true }, orderBy: { stop: "asc" } }, routeSales: { where: { status: "SOLD" }, include: { lines: true } } },
  });
  if (!trip) throw millRefusal("That trip is not one you can see.");
  const people = [trip.driverId, trip.salesRepId, trip.gateOutById, trip.gateInById, trip.loadedById, trip.countedById].filter((id): id is string => Boolean(id));
  const productIds = [...new Set([...trip.lines.map((line) => line.productId), ...trip.spares.map((spare) => spare.productId), ...trip.deliveries.flatMap((delivery) => delivery.lines.map((line) => line.productId))])];
  const [vehicle, profile, users, route, customers, orders, products, lots, exceptions, left, proposal, balance] = await Promise.all([
    db.equipment.findUnique({ where: { id: trip.vehicleId }, select: { equipmentCode: true, name: true, registrationNumber: true } }),
    db.millingVehicleProfile.findUnique({ where: { equipmentId: trip.vehicleId }, select: { capacityKg: true } }),
    db.user.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }),
    trip.routeId ? db.customerRoute.findUnique({ where: { id: trip.routeId }, select: { code: true, name: true } }) : null,
    db.customer.findMany({ where: { id: { in: [...trip.deliveries.map((delivery) => delivery.customerId), ...trip.routeSales.map((sale) => sale.customerId).filter((id): id is string => Boolean(id))] } }, select: { id: true, name: true } }),
    db.millingCustomerOrder.findMany({ where: { id: { in: trip.deliveries.map((delivery) => delivery.orderId) } }, select: { id: true, code: true } }),
    db.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, netWeightKg: true } }),
    db.millingLot.findMany({ where: { id: { in: trip.lines.map((line) => line.lotId) } }, select: { id: true, code: true } }),
    db.millingException.findMany({ where: { companyId: actor.companyId, targetType: "MillingDelivery", targetId: trip.id }, orderBy: { createdAt: "desc" } }),
    sparesLeft(db, trip.id),
    trip.status === "PLANNED" ? loadProposal(db, actor.companyId, trip.id) : Promise.resolve([]),
    ["RETURNED", "BALANCED", "CLOSED"].includes(trip.status) ? tripBalance(db, trip.id) : Promise.resolve([]),
  ]);
  // While planned: every released batch in the store, with what is kept for this trip and what else is free, for stores to load from.
  const storeBatches =
    trip.status === "PLANNED" && trip.storeLocationId
      ? await Promise.all(
          proposal.map(async (row) => {
            const free = await freeLots(db, actor.companyId, row.productId, trip.storeLocationId!);
            const kept = new Map(row.batches.map((batch) => [batch.lotId, batch]));
            const all = [...row.batches.map((batch) => ({ lotId: batch.lotId, code: batch.code, producedAt: batch.producedAt, kept: batch.bags, free: 0 }))];
            for (const lot of free) {
              const mine = all.find((entry) => entry.lotId === lot.lotId);
              if (mine) mine.free = lot.free.toNumber();
              else if (!kept.has(lot.lotId)) all.push({ lotId: lot.lotId, code: lot.code, producedAt: lot.producedAt, kept: 0, free: lot.free.toNumber() });
            }
            return { productId: row.productId, batches: all.sort((a, b) => a.producedAt.getTime() - b.producedAt.getTime()).map(({ producedAt, ...rest }) => ({ ...rest, producedOn: producedAt.toISOString().slice(0, 10) })) };
          }),
        )
      : [];
  const name = (id: string | null) => (id ? (users.find((user) => user.id === id)?.name ?? null) : null);
  const product = (id: string) => products.find((entry) => entry.id === id)?.name ?? "";
  return {
    trip: {
      id: trip.id,
      code: trip.code,
      status: trip.status,
      dispatchDate: trip.dispatchDate?.toISOString().slice(0, 10) ?? null,
      loadKg: num(trip.loadKg) ?? 0,
      capacityKg: num(profile?.capacityKg),
      fuelOutLitres: num(trip.fuelOutLitres),
      odometerOut: num(trip.odometerOut),
      driverOutAt: trip.driverOutAt?.toISOString() ?? null,
      fuelInLitres: num(trip.fuelInLitres),
      odometerIn: num(trip.odometerIn),
      driverInAt: trip.driverInAt?.toISOString() ?? null,
      fuelLitres: num(trip.fuelLitres),
      dispatchedAt: trip.dispatchedAt?.toISOString() ?? null,
      returnedAt: trip.returnedAt?.toISOString() ?? null,
      balancedAt: trip.balancedAt?.toISOString() ?? null,
      closedAt: trip.closedAt?.toISOString() ?? null,
      createdAt: trip.createdAt.toISOString(),
      driverId: trip.driverId,
      salesRepId: trip.salesRepId,
    },
    vehicle: vehicle ? { equipmentCode: vehicle.equipmentCode, name: vehicle.name, registration: vehicle.registrationNumber } : null,
    driver: name(trip.driverId),
    rep: name(trip.salesRepId),
    gateOutBy: name(trip.gateOutById),
    gateInBy: name(trip.gateInById),
    loadedBy: name(trip.loadedById),
    countedBy: name(trip.countedById),
    route: route ? `${route.code} · ${route.name}` : null,
    deliveries: trip.deliveries.map((delivery) => ({
      id: delivery.id,
      stop: delivery.stop,
      status: delivery.status,
      order: orders.find((order) => order.id === delivery.orderId)?.code ?? "",
      orderId: delivery.orderId,
      customer: customers.find((customer) => customer.id === delivery.customerId)?.name ?? "",
      shortAction: delivery.shortAction,
      payment: delivery.payment,
      paid: num(delivery.paidAmount),
      due: num(delivery.amountDue),
      invoiced: Boolean(delivery.invoiceId),
      lines: delivery.lines.map((line) => ({ id: line.id, productId: line.productId, product: product(line.productId), bags: line.bags, deliveredBags: line.deliveredBags })),
    })),
    spares: trip.spares.map((spare) => ({ productId: spare.productId, product: product(spare.productId), bags: spare.bags, left: left.get(spare.productId) ?? 0 })),
    routeSales: trip.routeSales.map((sale) => ({ id: sale.id, code: sale.code, customer: customers.find((customer) => customer.id === sale.customerId)?.name ?? sale.customerName ?? "Walk-in", bags: sale.lines.reduce((sum, line) => sum + line.bags, 0), total: num(sale.totalAmount), payment: sale.payment })),
    load: trip.lines.map((line) => ({
      id: line.id,
      productId: line.productId,
      product: product(line.productId),
      batch: lots.find((lot) => lot.id === line.lotId)?.code ?? "",
      bags: line.bags,
      returnedBags: line.returnedBags,
      damagedBags: line.damagedBags,
      missingBags: line.missingBags,
      damageReason: line.damageReason,
      missingSettlement: line.missingSettlement,
    })),
    proposal: proposal.map((row) => ({
      productId: row.productId,
      product: product(row.productId),
      bags: row.bags,
      batches: row.batches.map((batch) => ({ lotId: batch.lotId, code: batch.code, bags: batch.bags })),
      store: storeBatches.find((entry) => entry.productId === row.productId)?.batches ?? [],
    })),
    balance: balance.map((row) => ({ ...row, product: product(row.productId) })),
    exceptions: exceptions.map((exception) => ({ id: exception.id, code: exception.code, title: exception.title, status: exception.status })),
  };
}

export type TripView = Awaited<ReturnType<typeof tripView>>;
