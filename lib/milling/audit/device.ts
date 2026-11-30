import { AsyncLocalStorage } from "node:async_hooks";

import { trustedClientAddress } from "@/lib/platform/client-address";

import { deviceLabel, DEVICE_HEADER, DEVICE_LABEL_HEADER } from "./device-label";

/**
 * The device a mill request came from (Grandmeal spec, Audit trail: the
 * device is recorded with each change). The mill's pages send the browser's
 * visitor id and a short label on every call to `/api/milling/`; `millRoute`
 * reads them with the address and opens this context around the handler, and
 * every audit event the handler writes carries it (`writeMillAuditEvent`).
 *
 * A request without the header still has an address and a user agent, so the
 * device is "unknown" only by its id. Work done outside a request (a sweep run
 * from a list's loader, a test) has no device at all.
 */
export type MillDevice = { id: string | null; label: string; ip: string | null };

/**
 * One store for the process, on `globalThis`, as core's activity store is:
 * Next bundles each route on its own, and a second copy of this module would
 * open a store the audit helper never reads.
 */
const globalForDevice = globalThis as unknown as { millDeviceStorage: AsyncLocalStorage<MillDevice> | undefined };
const storage = (globalForDevice.millDeviceStorage ??= new AsyncLocalStorage<MillDevice>());

/** A visitor id is FingerprintJS's 32 hex characters; anything else is not one. */
const VISITOR_ID = /^[0-9a-z]{8,64}$/i;

export function deviceFromHeaders(headers: Headers): MillDevice {
  const raw = headers.get(DEVICE_HEADER)?.trim() ?? "";
  const sent = headers.get(DEVICE_LABEL_HEADER)?.trim().slice(0, 60) ?? "";
  const ip = trustedClientAddress(headers);
  return {
    id: VISITOR_ID.test(raw) ? raw.toLowerCase() : null,
    // The label is the browser's own reading of itself; without one, the user agent says as much.
    label: sent && /^[\w .,()/-]+$/.test(sent) ? sent : deviceLabel(headers.get("user-agent") ?? ""),
    ip: ip === "unknown" ? null : ip,
  };
}

export function runWithDevice<T>(device: MillDevice, fn: () => T): T {
  return storage.run(device, fn);
}

export function currentDevice(): MillDevice | undefined {
  return storage.getStore();
}
