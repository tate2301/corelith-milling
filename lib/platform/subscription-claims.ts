/**
 * The subscription's claim predicates — the pure half of
 * `lib/platform/subscription.ts`.
 *
 * Split out because the other half reads the database: it imports Prisma, and
 * a client component that only wants to know "is this workspace read-only?"
 * must not drag `pg`, `dns` and `fs` into the browser bundle with it. The
 * session's `subscriptionHealth` and `tenantStatus` claims are on the token
 * (`lib/auth-core/session-claims.ts`); a client reads them off `useSession`
 * and asks here.
 *
 * `lib/platform/subscription.ts` re-exports everything below, so server
 * callers keep their imports; enforcement.test.ts pins the blocking set
 * against `getSubscriptionHealth` itself so the two cannot drift in silence.
 */

export type SubscriptionHealthState =
  | "MISSING_SUBSCRIPTION"
  | "ACTIVE"
  | "EXPIRING_SOON"
  | "IN_GRACE"
  | "EXPIRED_BLOCKED";

/**
 * The tenant status a lapsed subscription produces.
 *
 * `enrichTokenClaims` stamps this on the JWT when `getSubscriptionHealth` comes
 * back with `shouldBlock`, and it is the ONLY non-ACTIVE status that means "the
 * bill is unpaid" rather than "an operator turned this tenant off". The proxy
 * has to tell those two apart: one is degraded, the other is closed.
 */
export const SUBSCRIPTION_INACTIVE_TENANT_STATUS = "SUBSCRIPTION_INACTIVE";

/** The error code a write refused for non-payment carries. */
export const SUBSCRIPTION_READ_ONLY_CODE = "SUBSCRIPTION_READ_ONLY";

function normalizedClaim(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toUpperCase();
  return normalized || null;
}

/**
 * The health states `getSubscriptionHealth` returns with `shouldBlock: true`.
 *
 * Kept as a set because the enforcement point is the proxy, which runs before
 * any database is reachable and can only see the `subscriptionHealth` state
 * already on the token.
 *
 * `MISSING_SUBSCRIPTION` is in here on purpose: a workspace with no subscription
 * row is a workspace nobody is billing, and the state machine has always treated
 * it as blocked. Under SS-1.2 that costs it its writes, not its data.
 */
const BLOCKING_HEALTH_STATES: ReadonlySet<string> = new Set<SubscriptionHealthState>([
  "MISSING_SUBSCRIPTION",
  "EXPIRED_BLOCKED",
]);

/** Whether a `SubscriptionHealth.state` value is one that blocks. */
export function isBlockingSubscriptionState(state: string | null | undefined): boolean {
  const normalized = normalizedClaim(state);
  return normalized ? BLOCKING_HEALTH_STATES.has(normalized) : false;
}

/** Whether a tenant status says "unpaid" rather than "switched off". */
export function isSubscriptionOnlyTenantStatus(status: string | null | undefined): boolean {
  return normalizedClaim(status) === SUBSCRIPTION_INACTIVE_TENANT_STATUS;
}

/**
 * Whether this session's workspace is degraded to read-only.
 *
 * Both signals are consulted because they are written at different moments: the
 * state is the richer one, and the tenant status is what an older token that
 * predates the `subscriptionHealth` claim still carries. Either one saying
 * "blocked" is enough — a workspace does not become writable again because half
 * of the claim is stale.
 */
export function isSubscriptionReadOnly(claims: {
  subscriptionHealth?: string | null;
  tenantStatus?: string | null;
}): boolean {
  return (
    isBlockingSubscriptionState(claims.subscriptionHealth) ||
    isSubscriptionOnlyTenantStatus(claims.tenantStatus)
  );
}