import type { PrismaClient } from "@prisma/client";

import { writePlatformAuditEvent, type AuditClient, type PlatformAuditArgs } from "@/lib/audit/platform";

import { currentDevice, type MillDevice } from "./device";

/**
 * The mill's audit events: core's hash-chained `writePlatformAuditEvent`, with
 * the device the request came from in the payload as `device: { id, label,
 * ip }`. The payload is part of the event's hash, so the device is as fixed
 * as the rest of the event. Outside a mill request there is no device and the
 * event is written as it was given.
 */
export async function writeMillAuditEvent(args: PlatformAuditArgs, client?: AuditClient): Promise<void> {
  const device = currentDevice();
  await writePlatformAuditEvent(device ? { ...args, payload: { ...args.payload, device } } : args, client);
}

/**
 * Note the device against the person: first seen once, then the last time
 * and address. Only a device with a visitor id is kept.
 */
export async function recordDeviceSighting(db: Pick<PrismaClient, "millingDevice">, args: { companyId: string; userId: string; device: MillDevice }) {
  const { id, label, ip } = args.device;
  if (!id) return;
  const now = new Date();
  await db.millingDevice.upsert({
    where: { companyId_userId_visitorId: { companyId: args.companyId, userId: args.userId, visitorId: id } },
    create: { companyId: args.companyId, userId: args.userId, visitorId: id, label, lastIp: ip, firstSeen: now, lastSeen: now },
    update: { label, lastIp: ip, lastSeen: now },
  });
}
