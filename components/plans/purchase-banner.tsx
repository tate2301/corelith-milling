"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

import { isBillingAdmin } from "@/lib/platform/plans";
import { fetchBillingPreferences } from "@/lib/preferences/api";

/**
 * The purchase banner (ST-buy): "{Vertical} is on", the two actions the board
 * draws — choose who can use it (Management › Users and roles), and the
 * vertical's own first move (the CRM's import leads). Drawn once for each
 * purchase: the dismissal is keyed to the payment, so the next thing bought
 * greets the workspace again, and nothing else ever does.
 */

/** Where a vertical's own first move goes, beside "Choose who can use it". */
const VERTICAL_FIRST_MOVE: Record<string, { label: string; href: string }> = {
  CRM: { label: "Import leads", href: "/crm/import" },
  RETAIL: { label: "Open the floor", href: "/retail" },
  GOLD: { label: "Open the mine", href: "/gold" },
  SCHOOLS: { label: "Open the school", href: "/schools/students" },
  WORKSHOP: { label: "Open the workshop", href: "/maintenance/work-orders" },
  PAYROLL: { label: "Open pay runs", href: "/payroll/runs" },
};

const DISMISS_KEY = "plans.purchase-banner";

export function PurchaseBanner() {
  const { data: session } = useSession();
  const maySeePlans = isBillingAdmin(session?.user?.role);
  const [dismissed, setDismissed] = React.useState<string | null>(null);

  React.useEffect(() => {
    const stored = window.localStorage.getItem(DISMISS_KEY);
    if (stored) setDismissed(stored);
  }, []);

  const billing = useQuery({
    queryKey: ["preferences", "billing"],
    queryFn: fetchBillingPreferences,
    enabled: Boolean(maySeePlans),
  });

  if (!maySeePlans || !billing.data?.lastPurchase) return null;
  const purchase = billing.data.lastPurchase;
  if (dismissed === purchase.id) return null;

  const dismiss = () => {
    window.localStorage.setItem(DISMISS_KEY, purchase.id);
    setDismissed(purchase.id);
  };

  return (
    <div
      className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm"
      role="status"
    >
      <b className="font-semibold text-[var(--text-strong)]">{purchase.label} is on</b>
      <span className="text-[var(--text-muted)]">Choose who can use it</span>
      <div className="ml-auto flex items-center gap-2">
        <Link
          href="/management/users"
          className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground"
          onClick={dismiss}
        >
          Choose who can use it
        </Link>
        {VERTICAL_FIRST_MOVE[purchase.vertical] ? (
          <Link
            href={VERTICAL_FIRST_MOVE[purchase.vertical]!.href}
            className="rounded-md border px-3 py-1.5 font-medium"
            onClick={dismiss}
          >
            {VERTICAL_FIRST_MOVE[purchase.vertical]!.label}
          </Link>
        ) : null}
        <button type="button" className="rounded-md p-1.5 text-[var(--text-muted)]" aria-label="Dismiss" onClick={dismiss}>
          ✕
        </button>
      </div>
    </div>
  );
}