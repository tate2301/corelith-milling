import { redirect } from "next/navigation";

import { movedTo } from "@/lib/books/moved";

/**
 * Plans and apps (/plans): canonical address for subscriptions, marketplace, and billing.
 *
 * Local views: Overview, Discover, Invoices and orders.
 * In Phase 1, forwards to existing billing and marketplace handlers.
 */
export default async function PlansIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const view = Array.isArray(params.view) ? params.view[0] : params.view;
  const tab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const target = view || tab;

  if (target === "discover" || target === "marketplace") {
    redirect(movedTo("/management/marketplace", params));
  }
  redirect(movedTo("/preferences/organization/billing", params));
}
