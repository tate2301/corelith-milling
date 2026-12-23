import { getServerSession } from "next-auth";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import RetailSuppliersPage from "@/app/retail/buying/suppliers/page";
import { authOptions } from "@/lib/auth";
import { canViewHrefWithEnabledFeatures } from "@/lib/platform/gating/nav-filter";

/**
 * Suppliers (/records/suppliers, TR-destinations): the Buying destination's
 * Suppliers view — one supplier directory, once per context. The shop's
 * supplier list draws here; a workspace without the shop's buying lands on
 * the Books supplier directory, exactly as the sidebar's resolver did.
 */
export default async function RecordsSuppliersPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");

  const features = (session.user as { enabledFeatures?: string[] }).enabledFeatures ?? [];
  if (!canViewHrefWithEnabledFeatures("/retail/buying/suppliers", features)) {
    redirect("/books/suppliers");
  }

  return (
    <Suspense>
      <RetailSuppliersPage />
    </Suspense>
  );
}