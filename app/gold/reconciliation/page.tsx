import Link from "next/link";

import { PageChrome } from "@/components/layout/page-chrome";
import { Button } from "@/components/ui/button";

/**
 * Reconciliation (/gold/reconciliation, TR-destinations): the destination's
 * view of the gold chain out against the gold in. The matching itself lives
 * where the records are — the settlement pipeline prices and freezes every
 * stage, and Exceptions holds the corrections — so this view is the door to
 * them, not a second copy of either.
 */
export default function GoldReconciliationPage() {
  return (
    <>
      <PageChrome title="Reconciliation" />
      <section className="mx-auto w-full max-w-prose space-y-3 p-6">
        <p className="text-sm text-pretty">
          The chain is reconciled where its records are: the settlement
          pipeline prices every stage and freezes what it computes, and
          Exceptions holds the corrections — a batch without a dispatch, a
          sale without a batch.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href="/gold/settlement/receipts">Open the pipeline</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/gold/exceptions?view=corrections">
              Corrections in Exceptions
            </Link>
          </Button>
        </div>
      </section>
    </>
  );
}
