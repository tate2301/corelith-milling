"use client";

import { DEVICE_HEADER, DEVICE_LABEL_HEADER, deviceLabel } from "@/lib/milling/audit/device-label";

/**
 * The device every mill request says it came from (Grandmeal spec, Audit
 * trail). FingerprintJS (5.3.0, MIT, vendored in `./vendor`) gives the browser
 * a visitor id; it is worked out once, kept in this browser's storage so it
 * stays the same, and sent with a short label on every call to `/api/milling/`
 * as `x-mill-device` and `x-mill-device-label`. The library loads lazily, the
 * first time a mill call needs the id.
 *
 * The mill's pages call their APIs through core's `fetchJson`, core's sheet
 * form and the rep's offline queue, so the header is added where they all
 * meet: `fetch`, patched once by `app/milling/layout.tsx`, for mill calls only.
 */

const KEY = "mill-device";
/** A first call waits this long for the fingerprint at most, then goes without it. */
const WAIT_MS = 1500;

let pending: Promise<string | null> | null = null;

function stored(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

async function fingerprint(): Promise<string | null> {
  const saved = stored();
  if (saved) return saved;
  try {
    const { load } = await import("./vendor/fingerprintjs");
    // Monitoring off: the library does not call its maker's servers.
    const agent = await load({ monitoring: false });
    const { visitorId } = await agent.get();
    try {
      window.localStorage.setItem(KEY, visitorId);
    } catch {
      // Blocked storage: the id is worked out again on the next page, and comes out the same.
    }
    return visitorId;
  } catch {
    return null;
  }
}

export function millVisitorId(): Promise<string | null> {
  pending ??= fingerprint();
  return pending;
}

function label(): string {
  const hints = (navigator as Navigator & { userAgentData?: { mobile?: boolean; platform?: string } }).userAgentData;
  const named = deviceLabel(navigator.userAgent);
  // A desktop-mode phone browser still says so through its client hints.
  return hints?.mobile && named.endsWith(" desktop") ? named.replace(/ desktop$/, " phone") : named;
}

/** The two headers for a mill call; without an id in time, the label alone. */
export async function millDeviceHeaders(): Promise<Record<string, string>> {
  const id = await Promise.race([millVisitorId(), new Promise<null>((resolve) => setTimeout(() => resolve(null), WAIT_MS))]);
  return id ? { [DEVICE_HEADER]: id, [DEVICE_LABEL_HEADER]: label() } : { [DEVICE_LABEL_HEADER]: label() };
}

/** A call to the mill's own API, on this origin. */
export function isMillApi(url: string, origin: string): boolean {
  try {
    const parsed = new URL(url, origin);
    return parsed.origin === origin && parsed.pathname.startsWith("/api/milling/");
  } catch {
    return false;
  }
}

const urlOf = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url);

type FetchHost = { fetch: typeof fetch; location: { origin: string } };
const PATCHED = Symbol.for("mill-device-fetch");

/**
 * Wrap `host.fetch` so each mill call carries the device headers. Headers a
 * caller set itself are kept. Other calls pass through untouched. Installed
 * once however often it is called.
 */
export function installMillDeviceFetch(host: FetchHost, headers: () => Promise<Record<string, string>> = millDeviceHeaders) {
  const original = host.fetch as typeof fetch & { [PATCHED]?: true };
  if (original[PATCHED]) return;
  const patched = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isMillApi(urlOf(input), host.location.origin)) return original.call(host, input, init);
    const merged = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    for (const [name, value] of Object.entries(await headers())) if (!merged.has(name)) merged.set(name, value);
    return original.call(host, input, { ...init, headers: merged });
  };
  host.fetch = Object.assign(patched, { [PATCHED]: true as const });
}

// Installed as the mill's layout loads, before any of its screens asks for data.
if (typeof window !== "undefined") installMillDeviceFetch(window);
