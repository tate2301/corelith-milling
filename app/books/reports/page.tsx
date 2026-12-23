import { PageChrome } from "@/components/layout/page-chrome";
import { SectionTab, SectionTabs } from "@/components/ui/section-tabs";

/**
 * Reports (Finance) (/books/reports, TR-destinations): one destination for
 * Books' ledger and close — Month end, Journals, General ledger, Trial
 * balance, Financial statements, Chart of accounts (the board's "Statements,
 * Ledger, Month end"). Each view is its own page; the tabs are the
 * destination's map.
 */
export default function BooksReportsPage() {
  return (
    <>
      <PageChrome title="Reports" />
      <SectionTabs label="Finance report views">
        <SectionTab to="/books/periods">Month end</SectionTab>
        <SectionTab to="/books/journals">Journals</SectionTab>
        <SectionTab to="/books/ledger">General ledger</SectionTab>
        <SectionTab to="/books/trial-balance">Trial balance</SectionTab>
        <SectionTab to="/books/financials">Financial statements</SectionTab>
        <SectionTab to="/books/chart">Chart of accounts</SectionTab>
      </SectionTabs>
      <section className="mx-auto w-full max-w-prose space-y-3 p-6">
        <p className="text-sm text-pretty">
          Books’ ledger and close, in one place: the month’s controls, the
          journals, the ledger it posts to, the trial balance it proves, the
          statements it reports, and the chart of accounts behind them.
        </p>
      </section>
    </>
  );
}
