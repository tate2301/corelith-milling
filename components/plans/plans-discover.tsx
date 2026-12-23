"use client";

import * as React from "react";

import { Button, ButtonLink, Icon, InputWithIcon, Segmented, Status, type IconName } from "@/components/core";
import { Mark, Price, VERTICAL_ICONS, money } from "@/components/preferences/organization/billing-view";
import type { MarketItem, MarketKind, MarketSection } from "@/lib/management/marketplace";

import { PlansLoadState } from "./plans-screen";
import { QuoteDialog, type QuoteSubject } from "./plans-quote";
import { useBillingPreferences } from "./use-billing";

const KIND_ICON: Record<MarketKind, IconName> = { forms: "edit", reports: "reports", documents: "docs", apps: "store" };

type Filter = "all" | MarketKind;

/**
 * Plans → Discover (WK-discover): what the workspace could add — the
 * verticals it does not run yet, each with its Add opening the quote, over
 * the catalogue the Marketplace held (reports, documents, forms, add-ons).
 * The tools row still filters the catalogue below it; the verticals above it
 * are the bill's own, so they are not filtered by kind.
 */
export function PlansDiscover({ sections }: { sections: MarketSection[] }) {
  const query = useBillingPreferences();
  const [filter, setFilter] = React.useState<Filter>("all");
  const [search, setSearch] = React.useState("");
  const [quote, setQuote] = React.useState<QuoteSubject | null>(null);
  const needle = search.trim().toLowerCase();
  const shown = sections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          (filter === "all" || item.kind === filter) &&
          (!needle || item.name.toLowerCase().includes(needle) || item.detail.toLowerCase().includes(needle)),
      ),
    }))
    .filter((section) => section.items.length > 0);

  const billing = query.data;
  const nextDate = billing?.subscription?.currentPeriodEnd ?? billing?.health.currentPeriodEnd ?? null;

  return (
    <>
      <VerticalsSection onAdd={setQuote} />
      <div className="tools">
        <Segmented<Filter>
          label="Kind"
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: "Everything" },
            { value: "forms", label: "Forms" },
            { value: "reports", label: "Reports" },
            { value: "documents", label: "Documents" },
            { value: "apps", label: "Apps" },
          ]}
        />
        <div className="end">
          <InputWithIcon
            type="search"
            aria-label="Search the catalogue"
            placeholder="Search the catalogue"
            wrapClassName="mk-find"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="muted" style={{ padding: "var(--space-16) var(--space-24)" }}>
          {needle ? `Nothing here is called “${search.trim()}”.` : "Nothing of this kind yet."}
        </p>
      ) : (
        shown.map((section, index) => (
          <section key={section.title} aria-labelledby={`discover-${index}`}>
            <div className="group-head">
              <h2 id={`discover-${index}`}>{section.title}</h2>
              <span className="sum">{section.items.length}</span>
            </div>
            <div className="list">
              {section.items.map((item) => (
                <CatalogueRow key={item.key} item={item} />
              ))}
            </div>
          </section>
        ))
      )}
      {billing && quote ? (
        <QuoteDialog
          open
          onOpenChange={(open) => {
            if (!open) setQuote(null);
          }}
          subject={quote}
          charges={billing.charges}
          nextInvoiceDate={nextDate}
          payments={billing.payments}
        />
      ) : null}
    </>
  );
}

/** The bill's own rows: what is installed, and what could be added at the workspace's rate. */
function VerticalsSection({ onAdd }: { onAdd: (subject: QuoteSubject) => void }) {
  const query = useBillingPreferences();
  if (query.isPending || query.isError) return <PlansLoadState query={query} />;

  const data = query.data!;
  const { charges, available } = data;

  return (
    <div className="form-sec">
      <header>
        <h2>Verticals</h2>
        <p>What you run, and what you could add. Each vertical is {money(charges.each, charges.currency)} a month at your size.</p>
      </header>
      <div className="body" style={{ gap: 0 }}>
        {charges.lines.map((line) => (
          <div className="setting ar" key={line.vertical}>
            <Mark code={line.vertical} icon={VERTICAL_ICONS[line.vertical] ?? "ws"} />
            <span className="t">
              <b>{line.label}</b>
              <span>Everything in it included</span>
            </span>
            <Price amount={line.amount} currency={charges.currency} />
            <Status tone="success">Installed</Status>
          </div>
        ))}
        {available.map((option) => (
          <div className="setting ar" key={option.vertical}>
            <Mark code={option.vertical} icon={VERTICAL_ICONS[option.vertical] ?? "ws"} />
            <span className="t">
              <b>{option.label}</b>
              <span>Everything in it included</span>
            </span>
            <Price amount={charges.each} currency={charges.currency} />
            <Button icon="plus" onClick={() => onAdd({ vertical: option.vertical, label: option.label })}>
              Add
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One thing in the catalogue: its mark, who makes it, its price and where Add goes. */
function CatalogueRow({ item }: { item: MarketItem }) {
  return (
    <div className="row mr2">
      {item.mark ? (
        // A product's mark, a fixed 32px SVG.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="pm" src={item.mark} alt="" width={32} height={32} />
      ) : (
        <span className="mi">
          <Icon name={KIND_ICON[item.kind]} size={20} />
        </span>
      )}
      <span className="t">
        <span className="lead truncate">{item.name}</span>
        <span className="truncate muted">{item.detail}</span>
      </span>
      <span className="muted truncate">{item.maker}</span>
      <span className="muted">{item.price}</span>
      <span className="a">
        <ButtonLink href={item.href} icon="plus">
          Add
        </ButtonLink>
      </span>
    </div>
  );
}