"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { DashboardFrame, DashSkeleton } from "@/components/dashboard-frame/dashboard-frame";
import { Panel } from "@/components/dashboard-frame/panel";
import { PageChrome } from "@/components/layout/page-chrome";
import { LoadError } from "@/components/list-frame/list-states";
import { Button } from "@/components/workspace/button";
import { Field } from "@/components/workspace/fields/field";
import { TextInput } from "@/components/workspace/fields/text-input";
import { Segmented } from "@/components/workspace/segmented";
import { StateBadge } from "@/components/workspace/state-badge";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

import { flush, queued, saveBoard, savedBoard, sendOrQueue } from "./rep-queue";

type Line = { id: string; productId: string; product: string; bags: number; deliveredBags: number | null; price: number; discount: number };
type Stop = { id: string; stop: number; status: string; customerId: string; customer: string; phone: string | null; lines: Line[] };
type Voucher = { id: string; code: string; kind: string; value: number };
type Board = {
  trip: { id: string; code: string; status: string; route: string | null; truck: string | null } | null;
  stops?: Stop[];
  spares?: Array<{ productId: string; product: string; bags: number; price: number }>;
  customers?: Array<{ id: string; name: string; blocked: boolean }>;
  vouchers?: Record<string, Voucher>;
};

const PAY = [
  { value: "CASH", label: "Cash" },
  { value: "ECOCASH", label: "EcoCash" },
  { value: "BANK", label: "Bank" },
  { value: "ON_ACCOUNT", label: "On account" },
] as const;
const usd = (value: number) => `$${value.toFixed(2)}`;
const whole = (value: string) => (/^\d+$/.test(value) ? Number(value) : null);
const voucherWords = (voucher: Voucher) => (voucher.kind === "PERCENT" ? `${voucher.value}% off` : voucher.kind === "PER_BAG" ? `${usd(voucher.value)} off a bag` : `${usd(voucher.value)} off`);

/**
 * The rep's terminal (Grandmeal spec, Stage 4): only this rep's trip, its
 * customers in stop order with the bags of each delivery, and the spare bags
 * left. Deliver, sell spares, add a customer, take a voucher, any payment.
 * No cost, margin or account figures. Works offline: what cannot be sent waits
 * on the phone and goes when signal returns.
 */
export function RepTrip() {
  const { toast } = useToast();
  const client = useQueryClient();
  const [waiting, setWaiting] = useState(0);
  const query = useQuery({
    queryKey: ["milling", "rep-trip"],
    queryFn: async () => {
      const board = await fetchJson<Board>("/api/milling/rep/trip");
      saveBoard(board);
      return board;
    },
    initialData: () => savedBoard<Board>() ?? undefined,
    staleTime: 0,
    refetchOnMount: "always",
  });

  useEffect(() => {
    const online = async () => {
      if (!queued().length) return;
      const result = await flush();
      setWaiting(result.left);
      if (result.sent) toast({ title: `${result.sent} sent now that signal is back` });
      for (const refusal of result.refused) toast({ title: `${refusal.what} was not accepted`, description: refusal.error, variant: "destructive" });
      void client.invalidateQueries({ queryKey: ["milling", "rep-trip"] });
    };
    void online();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [client, toast]);

  const after = async (outcome: Awaited<ReturnType<typeof sendOrQueue>>, what: string) => {
    if (outcome.sent) toast({ title: what });
    else if (outcome.queued) {
      setWaiting(queued().length);
      toast({ title: `${what}: waiting for signal`, description: "It is kept on the phone and sends itself when signal returns." });
    } else toast({ title: "Not accepted", description: outcome.error, variant: "destructive" });
    if (!("queued" in outcome && !outcome.queued)) void client.invalidateQueries({ queryKey: ["milling", "rep-trip"] });
  };

  const board = query.data;
  return (
    <>
      <PageChrome title={board?.trip ? `${board.trip.code}${board.trip.route ? ` · ${board.trip.route}` : ""}` : "My trip"} />
      {query.isError && !board ? (
        <LoadError noun="your trip" message={getApiErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <DashboardFrame variant="overview" label="My trip" toolbar={board?.trip?.truck ? <div role="toolbar" aria-label="Trip" className="cx-df-toolbar"><span className="cx-df-toolbar__quiet">{board.trip.truck}</span></div> : null}>
          {!board ? (
            <div className="cx-df-span-12">
              <DashSkeleton height={320} />
            </div>
          ) : !board.trip ? (
            <Panel span={12} title="No trip today" empty="When the manager puts you on a trip, its customers and spare bags show here." />
          ) : (
            <>
              {waiting ? (
                <Panel span={12} title="Waiting for signal" count={{ value: waiting, tone: "bad" }} empty="They send themselves when signal returns." />
              ) : null}
              {board.trip.status !== "OUT" ? (
                <Panel span={12} title="Not out yet" empty={`${board.trip.truck ?? "The truck"} is loaded and waits for the gate. Deliveries open once security clears it out.`} />
              ) : null}
              <Panel span={7} title="Stops" count={{ value: board.stops?.length ?? 0 }} empty={board.stops?.length ? null : "No deliveries on this trip: sell spare bags along the route."}>
                <div className="space-y-3 p-3">
                  {board.stops?.map((stop) => (
                    <StopCard key={stop.id} stop={stop} tripId={board.trip!.id} canDeliver={board.trip!.status === "OUT"} voucher={board.vouchers?.[stop.customerId] ?? null} onDone={after} />
                  ))}
                </div>
              </Panel>
              <Panel span={5} title="Bags free to sell" empty={board.spares?.length ? null : "No bags free to sell: spare bags and bags a customer did not take show here."}>
                <SellForm board={board} onDone={after} />
              </Panel>
            </>
          )}
        </DashboardFrame>
      )}
    </>
  );
}

const SHORT_HINT: Record<string, string> = {
  SELL_ELSEWHERE: "The order closes at what they took. The rest go under Bags free to sell, for another customer on this trip.",
  CLOSE_SHORT: "The order closes at what they took. The rest come back with the truck, and stores counts them into the store.",
  DELIVER_LATER: "The order stays open for the rest, for this customer on a later trip.",
};

function StopCard({ stop, tripId, canDeliver, voucher, onDone }: { stop: Stop; tripId: string; canDeliver: boolean; voucher: Voucher | null; onDone: (outcome: Awaited<ReturnType<typeof sendOrQueue>>, what: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [bags, setBags] = useState<Record<string, string>>(Object.fromEntries(stop.lines.map((line) => [line.id, String(line.bags)])));
  const [payment, setPayment] = useState<string>("CASH");
  const [paid, setPaid] = useState("");
  const [short, setShort] = useState<string>("SELL_ELSEWHERE");
  const [busy, setBusy] = useState(false);
  const due = stop.lines.reduce((sum, line) => {
    const delivered = whole(bags[line.id] ?? "") ?? 0;
    return sum + line.price * delivered - (line.bags ? (line.discount * delivered) / line.bags : 0);
  }, 0);
  const isShort = stop.lines.some((line) => (whole(bags[line.id] ?? "") ?? 0) < line.bags);
  const notTaken = stop.lines.reduce((sum, line) => sum + Math.max(0, line.bags - (whole(bags[line.id] ?? "") ?? 0)), 0);
  const done = stop.status !== "ASSIGNED";
  return (
    <div className="rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-medium">
            <span className="font-mono text-muted-foreground">{String(stop.stop).padStart(2, "0")}</span> {stop.customer}
          </div>
          <div className="text-sm text-muted-foreground">{stop.lines.map((line) => `${line.bags} × ${line.product}`).join(", ")}</div>
        </div>
        {done ? <StateBadge tone="ok">Delivered</StateBadge> : canDeliver ? <Button onClick={() => setOpen(!open)}>{open ? "Close" : "Deliver"}</Button> : null}
      </div>
      {open && !done ? (
        <div className="mt-3 space-y-3">
          {stop.lines.map((line) => (
            <Field key={line.id} label={`${line.product}: bags handed over`} hint={`${line.bags} on the order`}>
              {(props) => <TextInput {...props} mono right inputMode="numeric" value={bags[line.id] ?? ""} onChange={(event) => setBags({ ...bags, [line.id]: event.target.value })} />}
            </Field>
          ))}
          {isShort ? (
            <Field label={`${notTaken} ${notTaken === 1 ? "bag" : "bags"} not taken`} hint={SHORT_HINT[short] ?? ""}>
              {() => (
                <Segmented
                  aria-label="Bags not taken"
                  block
                  value={short}
                  onValueChange={setShort}
                  items={[
                    { value: "SELL_ELSEWHERE", label: "Sell to another customer" },
                    { value: "CLOSE_SHORT", label: "Back to the store" },
                    { value: "DELIVER_LATER", label: "Deliver later" },
                  ]}
                />
              )}
            </Field>
          ) : null}
          <Segmented aria-label="Pays" block value={payment} onValueChange={setPayment} items={PAY} />
          {payment !== "ON_ACCOUNT" ? (
            <Field label="Taken" hint={`${usd(due)} due${voucher ? ` · ${voucher.code} ${voucherWords(voucher)} applies on the order` : ""}`} optional>
              {(props) => <TextInput {...props} mono right inputMode="decimal" placeholder={due.toFixed(2)} value={paid} onChange={(event) => setPaid(event.target.value)} />}
            </Field>
          ) : null}
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const outcome = await sendOrQueue(
                `/api/milling/deliveries/${tripId}/deliver`,
                {
                  deliveryId: stop.id,
                  lines: stop.lines.map((line) => ({ lineId: line.id, deliveredBags: whole(bags[line.id] ?? "") ?? 0 })),
                  payment,
                  paidAmount: payment === "ON_ACCOUNT" ? null : paid ? Number(paid) : null,
                  shortAction: isShort ? short : null,
                },
                `${stop.customer} delivered`,
              );
              setBusy(false);
              setOpen(false);
              await onDone(outcome, `${stop.customer} delivered`);
            }}
          >
            Delivered
          </Button>
        </div>
      ) : null}
    </div>
  );
}

const NEW = "__new__";
const WALK_IN = "";

function SellForm({ board, onDone }: { board: Board; onDone: (outcome: Awaited<ReturnType<typeof sendOrQueue>>, what: string) => Promise<void> }) {
  const [customerId, setCustomerId] = useState<string>(WALK_IN);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [bags, setBags] = useState<Record<string, string>>({});
  const [payment, setPayment] = useState<string>("CASH");
  const [useVoucher, setUseVoucher] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!board.spares?.length) return null;
  const customer = board.customers?.find((entry) => entry.id === customerId) ?? null;
  const voucher = customerId && customerId !== NEW ? (board.vouchers?.[customerId] ?? null) : null;
  const total = board.spares.reduce((sum, spare) => sum + spare.price * (whole(bags[spare.productId] ?? "") ?? 0), 0);
  const canSell = board.trip?.status === "OUT" && total > 0 && !customer?.blocked && (customerId !== NEW || name.trim().length > 1) && !(payment === "ON_ACCOUNT" && !customerId);
  return (
    <div className="space-y-3 p-3">
      {board.spares.map((spare) => (
        <Field key={spare.productId} label={`${spare.product}`} hint={`${spare.bags} left · ${usd(spare.price)} a bag`} optional>
          {(props) => <TextInput {...props} mono right inputMode="numeric" placeholder="0" value={bags[spare.productId] ?? ""} onChange={(event) => setBags({ ...bags, [spare.productId]: event.target.value })} />}
        </Field>
      ))}
      <Field label="Customer" hint={customer?.blocked ? `${customer.name} owes on an earlier sale: no new sale until it is paid.` : undefined} warn={Boolean(customer?.blocked)}>
        {(props) => (
          <select {...props} className="cx-input" value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
            <option value={WALK_IN}>Walk-in</option>
            {board.customers?.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
                {entry.blocked ? " (owes)" : ""}
              </option>
            ))}
            <option value={NEW}>New customer</option>
          </select>
        )}
      </Field>
      {customerId === NEW ? (
        <>
          <Field label="New customer's name">{(props) => <TextInput {...props} value={name} onChange={(event) => setName(event.target.value)} />}</Field>
          <Field label="Phone" optional>
            {(props) => <TextInput {...props} inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />}
          </Field>
        </>
      ) : null}
      {voucher ? (
        <Segmented aria-label="Voucher" block value={useVoucher ? "yes" : "no"} onValueChange={(value) => setUseVoucher(value === "yes")} items={[{ value: "no", label: "No voucher" }, { value: "yes", label: `${voucher.code}: ${voucherWords(voucher)}` }]} />
      ) : null}
      <Segmented aria-label="Pays" block value={payment} onValueChange={setPayment} items={PAY} />
      <Button
        variant="primary"
        disabled={!canSell || busy}
        onClick={async () => {
          setBusy(true);
          const outcome = await sendOrQueue(
            `/api/milling/deliveries/${board.trip!.id}/sell`,
            {
              customerId: customerId && customerId !== NEW ? customerId : null,
              newCustomer: customerId === NEW ? { name: name.trim(), phone: phone.trim() || null } : null,
              lines: board.spares!.map((spare) => ({ productId: spare.productId, bags: whole(bags[spare.productId] ?? "") ?? 0 })).filter((line) => line.bags > 0),
              payment,
              voucherId: useVoucher && voucher ? voucher.id : null,
            },
            "Route sale",
          );
          setBusy(false);
          setBags({});
          setName("");
          setPhone("");
          setUseVoucher(false);
          await onDone(outcome, `Sold for ${usd(total)}`);
        }}
      >
        Sell {total ? usd(total) : ""}
      </Button>
    </div>
  );
}
