import { getServerSession } from "next-auth";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import RetailCustomersPage from "@/app/retail/customers/page";
import { authOptions } from "@/lib/auth";
import { canViewHrefWithEnabledFeatures } from "@/lib/platform/gating/nav-filter";

/**
 * Customers (/records/customers, TR-destinations): one customer record, once
 * per context — the board's "Foundation; shown once per context". The retail
 * context's list draws here; the CRM's own customers are companies, so that
 * context lands on them, exactly as the sidebar's resolver did. Contacts and
 * Statements are the destination's other views, at their own addresses.
 */
export default async function RecordsCustomersPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");

  const features = (session.user as { enabledFeatures?: string[] }).enabledFeatures ?? [];
  if (!canViewHrefWithEnabledFeatures("/retail/customers", features)) {
    redirect("/crm/companies");
  }

  return (
    <Suspense>
      <RetailCustomersPage />
    </Suspense>
  );
}
