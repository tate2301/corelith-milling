/**
 * Every call to the mill's API says which device it came from: the patched
 * `fetch` adds the headers to `/api/milling/` calls only, and keeps any the
 * caller set; the rep's offline queue sends them with each delivery, whether
 * sent at once or later from the queue.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { installMillDeviceFetch, isMillApi, millDeviceHeaders } from "./mill-device";

const ORIGIN = "https://mill.example.test";
const DEVICE = { "x-mill-device": "3f9a1c0b7e2d4a5b8c6d9e0f1a2b3c4d", "x-mill-device-label": "Chrome on Android phone" };

function host() {
  const calls: Array<{ url: string; headers: Headers }> = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input instanceof Request ? input.url : input), headers: new Headers(init?.headers) });
    return new Response("{}");
  });
  return { calls, target: { fetch: fetch as unknown as typeof globalThis.fetch, location: { origin: ORIGIN } } };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the mill's fetch", () => {
  it("knows a mill call from any other", () => {
    expect(isMillApi("/api/milling/stock/counts", ORIGIN)).toBe(true);
    expect(isMillApi(`${ORIGIN}/api/milling/trips`, ORIGIN)).toBe(true);
    expect(isMillApi("/api/inventory/movements", ORIGIN)).toBe(false);
    expect(isMillApi("https://elsewhere.test/api/milling/trips", ORIGIN)).toBe(false);
  });

  it("adds the device to mill calls only, keeping what the caller set", async () => {
    const { calls, target } = host();
    installMillDeviceFetch(target, async () => DEVICE);
    installMillDeviceFetch(target, async () => ({ "x-mill-device": "twice" }));
    await target.fetch("/api/milling/cost-treatments", { method: "POST", headers: { "content-type": "application/json" } });
    await target.fetch(new Request(`${ORIGIN}/api/milling/lots`, { headers: { "x-mill-device-label": "Set by the caller" } }));
    await target.fetch("/api/inventory/movements", { method: "POST" });
    expect(calls[0]!.headers.get("x-mill-device")).toBe(DEVICE["x-mill-device"]);
    expect(calls[0]!.headers.get("content-type")).toBe("application/json");
    expect(calls[1]!.headers.get("x-mill-device")).toBe(DEVICE["x-mill-device"]);
    expect(calls[1]!.headers.get("x-mill-device-label")).toBe("Set by the caller");
    expect(calls[2]!.headers.has("x-mill-device")).toBe(false);
  });
});

describe("the rep's offline queue", () => {
  it("sends the device with a delivery made now and one sent later from the queue", async () => {
    const store = new Map<string, string>([["mill-device", DEVICE["x-mill-device"]]]);
    const localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) };
    vi.stubGlobal("window", { localStorage });
    let online = false;
    vi.stubGlobal("navigator", { get onLine() { return online; }, userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/129.0.0.0 Mobile Safari/537.36" });
    const sent: Headers[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      sent.push(new Headers(init?.headers));
      return new Response(JSON.stringify({ data: { ok: true } }));
    });
    const { flush, sendOrQueue } = await import("./rep-queue");

    expect(await millDeviceHeaders()).toEqual(DEVICE);
    expect(await sendOrQueue("/api/milling/rep/deliveries", { bags: 2 }, "A delivery")).toEqual({ sent: false, queued: true });
    online = true;
    expect(await flush()).toMatchObject({ sent: 1, left: 0 });
    expect(await sendOrQueue("/api/milling/rep/deliveries", { bags: 3 }, "Another")).toMatchObject({ sent: true });
    expect(sent.map((headers) => headers.get("x-mill-device"))).toEqual([DEVICE["x-mill-device"], DEVICE["x-mill-device"]]);
    expect(sent.every((headers) => headers.get("x-mill-device-label") === "Chrome on Android phone")).toBe(true);
  });
});
