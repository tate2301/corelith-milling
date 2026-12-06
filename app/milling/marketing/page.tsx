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

type Board = {
  figures: { buyersThisMonth: number; bagsThisMonth: number; waitingForRep: number; withRep: number; sold: number };
  orders: DeskOrder[];
  buyers: Array<{ id: string; name: string; phone: string | null; orders: number; bags: number; last: string }>;
};

const whole = (value: number) => value.toLocaleString("en-GB");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Harare", day: "numeric", month: "short" });

/** Where an order is, in marketing's words: it changes nothing after it is logged. */
function stateOf(order: Board["orders"][number]) {
  if (order.status === "PENDING") return order.rep ? { tone: "hollow" as const, label: "With the rep" } : { tone: "neutral" as const, label: "Waiting for a rep" };
  if (order.status === "ONGOING") return { tone: "hollow" as const, label: "Confirmed" };
  if (order.status === "COMPLETE" || order.status === "CLOSED") return { tone: "ok" as const, label: "Sold" };
  return { tone: "neutral" as const, label: "Cancelled" };
}

/**
 * Marketing's own board (Grandmeal spec, Stage 2): marketing goes out, finds
 * buyers and logs each with what they want. Here are the buyers it brought
 * in this month, its orders and how far each has got. The accountant or a
 * manager assigns each to a rep. No money shows.
 */
export default function MarketingPage() {
  const query = useQuery({ queryKey: ["milling", "marketing"], queryFn: () => fetchJson<Board>("/api/milling/marketing") });
  const board = query.data;
  const toolbar = (
    <div role="toolbar" aria-label="Marketing" className="cx-df-toolbar cx-df-toolbar--wrap">
      <span className="cx-df-toolbar__quiet">Your buyers and orders</span>
    </div>
  );
  return (
    <>
      <PageChrome title="My buyers" primary={{ label: "Log a buyer's order", icon: "plus", sheet: "mill-order-new" }} />
      {query.isError ? (
        <LoadError noun="buyers" message={getApiErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <DashboardFrame variant="overview" label="My buyers" toolbar={toolbar}>
          {!board ? (
            <div className="cx-df-span-12">
              <DashSkeleton height={240} />
            </div>
          ) : (
            <>
              <div className="cx-df-span-12">
                <KpiStrip
                  items={[
                    { label: "Buyers this month", value: whole(board.figures.buyersThisMonth), note: `${whole(board.figures.bagsThisMonth)} bags ordered` },
                    { label: "Waiting for a rep", value: whole(board.figures.waitingForRep) },
                    { label: "With a rep", value: whole(board.figures.withRep) },
                    { label: "Sold", value: whole(board.figures.sold) },
                  ]}
                />
              </div>
              <Panel span={7} title="My orders" count={{ value: board.orders.length }} link={{ href: "/milling/orders", label: "All my orders" }} empty={board.orders.length ? null : "No orders yet. Log the first buyer you find."}>
                <StatusList
                  items={board.orders.map((order) => ({
                    id: order.id,
                    // A row downloads the quotation to send to the buyer.
                    href: order.quotation?.pdf,
                    name: order.customer,
                    state: stateOf(order),
                    figure: whole(order.bags),
                    sub: "bags",
                    meta: [order.code, order.quotation ? `quotation ${order.quotation.number}: download` : null, `logged ${day(order.loggedAt)}`, order.rep ? `rep ${order.rep}` : null].filter(Boolean).join(" · "),
                  }))}
                />
              </Panel>
              <Panel span={5} title="My buyers" count={{ value: board.buyers.length }} empty={board.buyers.length ? null : "The buyers you log appear here."}>
                <StatusList
                  items={board.buyers.map((buyer) => ({
                    id: buyer.id,
                    name: buyer.name,
                    state: { tone: "hollow" as const, label: `${buyer.orders} ${buyer.orders === 1 ? "order" : "orders"}` },
                    figure: whole(buyer.bags),
                    sub: "bags",
                    meta: [buyer.phone, `last ${day(buyer.last)}`].filter(Boolean).join(" · "),
                  }))}
                />
              </Panel>
            </>
          )}
        </DashboardFrame>
      )}
    </>
  );
}
