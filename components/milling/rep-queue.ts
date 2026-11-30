"use client";

/**
 * The rep's terminal works offline (Grandmeal spec, Stage 4): rural routes
 * drop out. A delivery or route sale that cannot reach the server waits on
 * the phone, with the id it was made under, and is sent again when signal
 * returns. The server makes each id once, so a request sent twice is one
 * delivery or one sale. The last trip loaded is kept too, to show offline.
 */

import { millDeviceHeaders } from "./mill-device";

const QUEUE = "mill-rep-queue";
const BOARD = "mill-rep-board";

export type Queued = { id: string; url: string; body: Record<string, unknown>; what: string; at: string };

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A full or blocked store: the request is sent online only.
  }
}

export const queued = () => read<Queued[]>(QUEUE, []);
export const savedBoard = <T>() => read<T | null>(BOARD, null);
export const saveBoard = (board: unknown) => write(BOARD, board);

export const requestId = () => `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

type Outcome = { sent: true; data: unknown } | { sent: false; queued: true } | { sent: false; queued: false; error: string };

/** A delivery sent from the queue says which phone it was made on, as one sent at once does. */
async function send(url: string, body: Record<string, unknown>) {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(await millDeviceHeaders()) }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => null);
  if (!response.ok) return { ok: false as const, error: String((payload as { error?: string } | null)?.error ?? "That was not accepted.") };
  return { ok: true as const, data: (payload as { data?: unknown } | null)?.data ?? payload };
}

/** Send now; without signal, keep it to send later. A refusal from the server is shown, not queued. */
export async function sendOrQueue(url: string, body: Record<string, unknown>, what: string): Promise<Outcome> {
  const withId = { ...body, clientRequestId: (body.clientRequestId as string | undefined) ?? requestId() };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    write(QUEUE, [...queued(), { id: String(withId.clientRequestId), url, body: withId, what, at: new Date().toISOString() }]);
    return { sent: false, queued: true };
  }
  try {
    const result = await send(url, withId);
    return result.ok ? { sent: true, data: result.data } : { sent: false, queued: false, error: result.error };
  } catch {
    write(QUEUE, [...queued(), { id: String(withId.clientRequestId), url, body: withId, what, at: new Date().toISOString() }]);
    return { sent: false, queued: true };
  }
}

/** Send what waited. What the server refuses comes off the queue with its reason; what fails to reach it stays. */
export async function flush(): Promise<{ sent: number; refused: Array<{ what: string; error: string }>; left: number }> {
  const waiting = queued();
  const left: Queued[] = [];
  const refused: Array<{ what: string; error: string }> = [];
  let sent = 0;
  for (const item of waiting) {
    try {
      const result = await send(item.url, item.body);
      if (result.ok) sent += 1;
      else refused.push({ what: item.what, error: result.error });
    } catch {
      left.push(item);
    }
  }
  write(QUEUE, left);
  return { sent, refused, left: left.length };
}
