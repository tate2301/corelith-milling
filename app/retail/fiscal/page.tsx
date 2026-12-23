import Link from "next/link";

import { PageChrome } from "@/components/layout/page-chrome";
import { SectionTab, SectionTabs } from "@/components/ui/section-tabs";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Fiscal exceptions (/retail/fiscal, TR-destinations): the day's fiscal
 * exceptions — Open while they wait, Resolved once the day closes and the
 * device's record is clean (the board's two views). The records live with the
 * tills' end of day, so the views are the doors to them.
 */
export default async function RetailFiscalPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const state = params.state === "resolved" ? "resolved" : "open";

  return (
    <>
      <PageChrome title="Fiscal exceptions" />
      <SectionTabs label="Fiscal exception views">
        <SectionTab to="/retail/fiscal?state=open" active={state === "open"}>
          Open
        </SectionTab>
        <SectionTab to="/retail/fiscal?state=resolved" active={state === "resolved"}>
          Resolved
        </SectionTab>
      </SectionTabs>
      <section className="mx-auto w-full max-w-prose space-y-3 p-6">
        <p className="text-sm text-pretty">
          {state === "open" ? (
            <>The exceptions still open for this site — a drawer whose fiscal record is not clean. They are read with the tills at end of day.</>
          ) : (
            <>The exceptions the day closed resolved — what was cleared, and when.</>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link className="text-sm underline underline-offset-2" href="/retail/shifts/end-of-day">
            End of day
          </Link>
        </div>
      </section>
    </>
  );
}
