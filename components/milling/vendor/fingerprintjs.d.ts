/**
 * The part of FingerprintJS 5.3.0's API the mill uses (`fingerprintjs.js`, MIT,
 * see FINGERPRINTJS-LICENSE). The library's full types are in its package.
 */
export interface Agent {
  get(): Promise<{ visitorId: string }>;
}

export function load(options?: { delayFallback?: number; debug?: boolean; monitoring?: boolean }): Promise<Agent>;
