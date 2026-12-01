import { redirect } from "next/navigation";

import { movedTo } from "@/lib/books/moved";

/**
 * Buying (/buying): canonical address for purchasing, orders, and receipts.
 *
 * Local views: Orders, Suppliers, Receipts, Approvals.
 * In Phase 1, forwards to existing buying handlers.
 */
export default async function BuyingIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const view = Array.isArray(params.view) ? params.view[0] : params.view;
  const tab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const target = view || tab;

  if (target === "suppliers") {
    redirect(movedTo("/retail/buying/suppliers", params));
  }
  if (target === "receipts" || target === "deliveries") {
    redirect(movedTo("/retail/buying/deliveries", params));
  }
  if (target === "requisitions") {
    redirect(movedTo("/retail/buying/requisitions", params));
  }
  redirect(movedTo("/retail/buying/orders", params));
}
