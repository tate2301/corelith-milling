"use client";

import { format, isToday } from "date-fns";

import { ButtonLink, Empty, Icon, Tabs, type IconName } from "@/components/core";
import { KitPage } from "@/components/management/ui";
import { WORK_TABS, WORK_TAB_LABELS, type WorkRow, type WorkTab, type WorkView } from "@/lib/work/view";

/** The mark beside a row: the thing it came from. */
const SOURCE_ICONS: Record<WorkRow["source"], IconName> = {
  task: "list",
  approval: "check",
  report: "reports",
  vane: "foryou",
  decided: "check",
};

/** "09:40" today, then the day. */
const when = (iso: string) => {
  const date = new Date(iso);
  return isToday(date) ? format(date, "HH:mm") : format(date, "d MMM");
};

function Row({ row }: { row: WorkRow }) {
  return (
    <div className="row mr2">
      <span className="mi">
        <Icon name={SOURCE_ICONS[row.source]} size={20} />
      </span>
      <span className="t">
        <span className="lead truncate">{row.title}</span>
        <span className="truncate muted">{row.detail}</span>
      </span>
      <span className="muted truncate">{when(row.at)}</span>
      <span className="a">
        {row.action ? (
          <ButtonLink href={row.action.href} icon="chev">
            {row.action.label}
          </ButtonLink>
        ) : null}
      </span>
    </div>
  );
}

/** One tab's flat list, newest or soonest first as the source ordered it. */
function FlatList({ rows, empty }: { rows: WorkRow[]; empty: { icon: IconName; title: string; line: string } }) {
  if (rows.length === 0) return <Empty icon={empty.icon} title={empty.title}>{empty.line}</Empty>;
  return (
    <div className="list">
      {rows.map((row) => (
        <Row key={row.key} row={row} />
      ))}
    </div>
  );
}

/** Inbox (WK-mywork): what needs you, what Vane found, and what is due today. */
function Inbox({ view }: { view: WorkView }) {
  const { counts, needsYou, vaneFound, today } = view;
  const sections = [
    { id: "needs-you", title: "Needs you", rows: needsYou, empty: { icon: "check" as IconName, title: "Nothing waits for your yes", line: "When a requisition, a count or a price change is asked for, it lands here." } },
    { id: "vane-found", title: "Vane found", rows: vaneFound, empty: { icon: "foryou" as IconName, title: "Vane has nothing for you", line: "When Vane finds something that needs you, it puts it here." } },
    { id: "today", title: "Today", rows: today, empty: { icon: "list" as IconName, title: "Nothing is due today", line: "Your tasks in and past due, and today's report, gather here." } },
  ];
  return (
    <>
      <div className="finding" style={{ padding: 0 }}>
        <p className="lede-figure">
          {counts.inbox > 0
            ? `${counts.inbox} ${counts.inbox === 1 ? "thing" : "things"} need you. `
            : "Nothing needs you. "}
          <span className="q">What waits for your yes, what Vane found, and what is due today.</span>
        </p>
      </div>
      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`work-${section.id}`}>
          <div className="group-head">
            <h2 id={`work-${section.id}`}>{section.title}</h2>
            <span className="sum">{section.rows.length}</span>
          </div>
          {section.rows.length === 0 ? (
            <Empty icon={section.empty.icon} title={section.empty.title}>
              {section.empty.line}
            </Empty>
          ) : (
            <div className="list">
              {section.rows.map((row) => (
                <Row key={row.key} row={row} />
              ))}
            </div>
          )}
        </section>
      ))}
    </>
  );
}

/**
 * My work (WK-mywork): one route, five tabs — Inbox, Tasks, Approvals, Daily
 * reports, Decided — on one list of what needs this person. The tabs are
 * links (`?tab=` is the canonical spelling, as Plans), so a tab is sendable
 * and the back arrow returns to it. The page itself is signed-in only; each
 * source inside keeps the gate it already has.
 */
export function WorkList({ view }: { view: WorkView }) {
  const tab: WorkTab = view.tab;
  return (
    <KitPage title="My work" mark={<Icon name="list" />} width={880}>
      <Tabs
        label="My work"
        value={tab}
        items={WORK_TABS.map((value) => ({
          value,
          label: WORK_TAB_LABELS[value],
          href: value === "inbox" ? "/work" : `/work?tab=${value}`,
          // A zero is not a count: only a tab with something in it carries one.
          count: view.counts[value] > 0 ? view.counts[value] : undefined,
        }))}
      />
      <div style={{ paddingTop: 16 }}>
        {tab === "inbox" ? (
          <Inbox view={view} />
        ) : tab === "tasks" ? (
          <FlatList
            rows={view.tasks}
            empty={{ icon: "list", title: "No open tasks", line: "A task you are given lands here, soonest due first." }}
          />
        ) : tab === "approvals" ? (
          <FlatList
            rows={view.needsYou}
            empty={{ icon: "check", title: "Nothing waits for your yes", line: "What you may approve shows here, oldest first." }}
          />
        ) : tab === "reports" ? (
          <FlatList
            rows={view.reports}
            empty={{ icon: "reports", title: "No daily reports yet", line: "Your day's report is here once it is generated." }}
          />
        ) : (
          <FlatList
            rows={view.decided}
            empty={{ icon: "check", title: "Nothing decided yet", line: "What this workspace approved or rejected shows here." }}
          />
        )}
      </div>
    </KitPage>
  );
}