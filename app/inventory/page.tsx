import { redirect } from "next/navigation";

import { movedTo } from "@/lib/books/moved";

/**
 * Inventory (/inventory): canonical address for stock and catalogue.
 *
 * Local views: Items, Availability, Movements, Counts.
 * In Phase 1, forwards to existing stock handlers.
 */
export default async function InventoryIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const view = Array.isArray(params.view) ? params.view[0] : params.view;
  const tab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const target = view || tab;

  if (target === "movements") {
    redirect(movedTo("/retail/stock/movements", params));
  }
  if (target === "counts") {
    redirect(movedTo("/retail/stock/counts", params));
  }
  redirect(movedTo("/retail/stock", params));
}
