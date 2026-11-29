"use client";

import { useQuery } from "@tanstack/react-query";

import { DashboardFrame, DashSkeleton } from "@/components/dashboard-frame/dashboard-frame";
import { KpiStrip } from "@/components/dashboard-frame/kpi-tile";
import { Panel } from "@/components/dashboard-frame/panel";
import { StatusList } from "@/components/dashboard-frame/status-list";
import { PageChrome } from "@/components/layout/page-chrome";
import { LoadError } from "@/components/list-frame/list-states";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import type { DeskOrder } from "@/lib/milling/distribution/desk";

type Desk = {
  money: boolean;
  figures: { toAssign: number; unconfirmed: number; waitingTrip: number; awaitingClose?: number; openToClose?: number };
  toAssign: DeskOrder[];
  unconfirmed: DeskOrder[];
  waitingTrip: DeskOrder[];
  reps: Array<{ id: string; name: string; orders: number; bags: number }>;
};

const whole = (value: number) => value.toLocaleString("en-GB");
const usd = (value: number) => `$${value.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Harare", day: "numeric", month: "short" });
const assign = (id: string) => `/milling/sales-desk?sheet=mill-order-assign&ids=${id}`;

function items(orders: DeskOrder[], state: { tone: "neutral" | "hollow" | "ok"; label: string }, href?: (order: DeskOrder) => string) {
  return orders.map((order) => ({
    id: order.id,
    href: href?.(order),
    name: order.customer,
    state,
    figure: whole(order.bags),
    sub: "bags",
    meta: [order.code, order.agent ? `by ${order.agent}` : null, order.rep ? `rep ${order.rep}` : null, order.driver ? `driver ${order.driver}` : null, order.wantedBy ? `wanted ${day(order.wantedBy)}` : `logged ${day(order.loggedAt)}`].filter(Boolean).join(" · "),
  }));
}

/**
 * The sales desk (Grandmeal spec, Stage 2), for the accountant and the
 * managers: the buyers marketing logged, waiting for a rep (open one to
 * assign a rep and, if wanted, a driver), those a rep has not confirmed yet,
 * those confirmed and waiting for a trip, and each rep's load. Accounting
 * also sees the money waiting to close.
 */
export default function SalesDeskPage() {
  const query = useQuery({ queryKey: ["milling", "sales-desk"], queryFn: () => fetchJson<Desk>("/api/milling/sales-desk"), refetchInterval: 60_000 });
  const desk = query.data;
  const toolbar = (
    <div role="toolbar" aria-label="Sales desk" className="cx-df-toolbar cx-df-toolbar--wrap">
      <span className="cx-df-toolbar__quiet">Logged orders and who has them</span>
    </div>
  );
  return (
    <>
      <PageChrome title="Sales desk" />
      {query.isError ? (
        <LoadError noun="sales desk" message={getApiErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <DashboardFrame variant="overview" label="Sales desk" toolbar={toolbar}>
          {!desk ? (
            <div className="cx-df-span-12">
              <DashSkeleton height={240} />
            </div>
          ) : (
            <>
              <div className="cx-df-span-12">
                <KpiStrip
                  items={[
                    { label: "To assign", value: whole(desk.figures.toAssign) },
                    { label: "Not confirmed by the rep", value: whole(desk.figures.unconfirmed) },
                    { label: "Waiting for a trip", value: whole(desk.figures.waitingTrip) },
                    ...(desk.money ? [{ label: "Awaiting close", value: whole(desk.figures.awaitingClose ?? 0), note: `${usd(desk.figures.openToClose ?? 0)} open` }] : []),
                  ]}
                />
              </div>
              <Panel span={7} title="To assign" count={{ value: desk.toAssign.length }} link={{ href: "/milling/orders", label: "All orders" }} empty={desk.toAssign.length ? null : "Every logged order has a rep."}>
                <StatusList items={items(desk.toAssign, { tone: "neutral", label: "Assign a rep" }, (order) => assign(order.id))} />
              </Panel>
              <Panel span={5} title="Reps" count={{ value: desk.reps.length }} empty={desk.reps.length ? null : "Nobody is in the Sales rep group yet: add them in Who does what."}>
                <StatusList
                  items={desk.reps.map((rep) => ({
                    id: rep.id,
                    name: rep.name,
                    state: { tone: rep.orders ? ("hollow" as const) : ("ok" as const), label: rep.orders ? `${rep.orders} open` : "Free" },
                    figure: whole(rep.bags),
                    sub: "bags open",
                    meta: "",
                  }))}
                />
              </Panel>
              <Panel span={6} title="Not confirmed by the rep" count={{ value: desk.unconfirmed.length }} empty={desk.unconfirmed.length ? null : "Every assigned order is confirmed."}>
                <StatusList items={items(desk.unconfirmed, { tone: "hollow", label: "With the rep" }, (order) => assign(order.id))} />
              </Panel>
              <Panel span={6} title="Waiting for a trip" count={{ value: desk.waitingTrip.length }} link={{ href: "/milling/deliveries", label: "Trips" }} empty={desk.waitingTrip.length ? null : "Every confirmed order is on a trip."}>
                <StatusList items={items(desk.waitingTrip, { tone: "ok", label: "Confirmed" })} />
              </Panel>
              {desk.money ? (
                <Panel span={12} title="Money" link={{ href: "/milling/close-out", label: "Awaiting close" }}>
                  <p className="cx-df-panel__empty">
                    Waiting for the money to be confirmed: {desk.figures.awaitingClose === 1 ? "1 delivery or sale" : `${whole(desk.figures.awaitingClose ?? 0)} deliveries and sales`}, {usd(desk.figures.openToClose ?? 0)} open. Money paid out, lunch or an advance, is a voucher under{" "}
                    <a href="/books/claims">Books › Claims and petty cash</a>; it posts to the books as it is written.
                  </p>
                </Panel>
              ) : null}
            </>
          )}
        </DashboardFrame>
      )}
    </>
  );
}
