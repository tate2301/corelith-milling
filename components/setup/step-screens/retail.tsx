"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

/**
 * The retail track's step screens (SU-Retail-2/3/4/5), rendered inside the
 * setup frame's 720px column as its `children`.
 *
 * Rule 02 lives in every screen: **everything saves as you go** — each save
 * POSTs to `/api/setup/step/retail`, then refreshes so the frame's own reads
 * (`lib/setup/tracks.ts`) tick the step. Rule 06 in the last: a test sale
 * says it is a test and prints as one.
 */

/** One field, the frame's own look (see `step-screen.tsx`). */
const FIELD = "h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 shadow-[0_0_0_1px_var(--line)]";

/** Money and figures read in `font-mono` (the design system's rule for numbers). */
const FIGURE = "font-mono";

/** US$ 4.20 — the board's own way of drawing a price. */
const usd = (value: number) => `US$ ${value.toFixed(2)}`;

/** The save every screen shares (rule 02): POST, refresh, keep the error. */
function useStepSave() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (body: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
    setBusy(true);
    setError(null);
    try {
      const out = await fetchJson<Record<string, unknown>>("/api/setup/step/retail", {
        method: "POST",
        body: JSON.stringify(body),
      });
      router.refresh();
      return out;
    } catch (failure) {
      setError(getApiErrorMessage(failure, "The step did not save. Try again."));
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error };
}

const SaveError = ({ error }: { error: string | null }) =>
  error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null;

/* ---------------------------------------------------------------------- *
 * 3 · Products and prices (SU-Retail-2)
 * ---------------------------------------------------------------------- */

/** What the server passes: the workspace's products as they stand. */
export type RetailProductsInitial = {
  items: Array<{ id: string; name: string; barcode: string | null; unit: string | null; price: number | null }>;
};

/** One row not saved yet: typed by hand or parsed out of an imported file. */
type ProductDraft = { name: string; barcode: string; unit: string; price: string; chosen: boolean };

export function RetailProductsScreen({ initial }: { initial: RetailProductsInitial }) {
  const { save, busy, error } = useStepSave();
  const [drafts, setDrafts] = React.useState<ProductDraft[]>([]);
  const [adding, setAdding] = React.useState(false);
  const [name, setName] = React.useState("");
  const [barcode, setBarcode] = React.useState("");
  const [unit, setUnit] = React.useState("each");
  const [price, setPrice] = React.useState("");

  const chosen = drafts.filter((draft) => draft.chosen);
  const priced = chosen.filter((draft) => draft.price.trim() !== "" && Number.isFinite(Number(draft.price))).length;
  const allChosen = drafts.length > 0 && chosen.length === drafts.length;

  /** "One by one" (the board's own words): a row typed at a time. */
  const addRow = () => {
    if (!name.trim()) return;
    setDrafts((current) => [...current, { name: name.trim(), barcode: barcode.trim(), unit: unit.trim(), price: price.trim(), chosen: true }]);
    setName("");
    setBarcode("");
    setPrice("");
  };

  /** "Import a file": CSV with the columns name,barcode,unit,price, parsed here. */
  const importFile = async (file: File) => {
    const rows = (await file.text())
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split(","));
    const body = rows[0]?.[0]?.trim().toLowerCase() === "name" ? rows.slice(1) : rows;
    setDrafts((current) => [
      ...current,
      ...body
        .map((cells) => ({
          name: (cells[0] ?? "").trim(),
          barcode: (cells[1] ?? "").trim(),
          unit: (cells[2] ?? "").trim(),
          price: (cells[3] ?? "").trim(),
          chosen: true,
        }))
        .filter((draft) => draft.name !== ""),
    ]);
  };

  /** Rule 02: the chosen rows save now, and the step's reads refresh with them. */
  const saveChosen = async () => {
    if (chosen.length === 0) return;
    const items = chosen.map((draft) => ({
      name: draft.name,
      barcode: draft.barcode || null,
      unit: draft.unit || null,
      price: draft.price.trim() === "" ? null : Number(draft.price),
    }));
    const out = await save({ step: "products", items });
    if (out) setDrafts((current) => current.filter((draft) => !draft.chosen));
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-2)]">Add your products</p>

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-8 cursor-pointer items-center rounded-[7px] px-3 text-sm shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]">
          Import a file
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importFile(file);
              event.target.value = "";
            }}
          />
        </label>
        <button
          type="button"
          onClick={() => setAdding((current) => !current)}
          className="h-8 rounded-[7px] px-3 text-sm shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
        >
          One by one
        </button>
        <button
          type="button"
          onClick={() => setDrafts((current) => current.map((draft) => ({ ...draft, chosen: !allChosen })))}
          className="h-8 rounded-[7px] px-3 text-sm shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
        >
          {allChosen ? "Choose none" : "Choose all"}
        </button>
      </div>

      {adding ? (
        <div className="grid gap-2 rounded-[8px] p-3 shadow-[0_0_0_1px_var(--line)] sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="block text-sm font-medium">Product</span>
            <input className={FIELD} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="space-y-1.5">
            <span className="block text-sm font-medium">Barcode</span>
            <input className={FIELD} value={barcode} inputMode="numeric" onChange={(event) => setBarcode(event.target.value)} />
          </label>
          <label className="space-y-1.5">
            <span className="block text-sm font-medium">Unit</span>
            <input className={FIELD} value={unit} onChange={(event) => setUnit(event.target.value)} />
          </label>
          <label className="space-y-1.5">
            <span className="block text-sm font-medium">Price</span>
            <input className={FIELD} value={price} inputMode="decimal" placeholder="4.20" onChange={(event) => setPrice(event.target.value)} />
          </label>
          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={!name.trim()}
              onClick={addRow}
              className="h-8 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)]"
            >
              Add a row
            </button>
          </div>
        </div>
      ) : null}

      <p className={`${FIGURE} text-xs text-[var(--ink-3)]`} aria-live="polite">
        {chosen.length} chosen · {priced} priced
      </p>

      {/* The board's rows: Product / Barcode / Unit / Price. */}
      <div className="space-y-0.5">
        <div className={`${FIGURE} grid grid-cols-[1fr_7rem_4rem_5rem] gap-2 px-3 text-xs text-[var(--ink-3)]`}>
          <span>Product</span>
          <span>Barcode</span>
          <span>Unit</span>
          <span className="text-right">Price</span>
        </div>
        {initial.items.map((item) => (
          <div
            key={item.id}
            className="grid grid-cols-[1fr_7rem_4rem_5rem] items-center gap-2 rounded-[7px] px-3 py-2 shadow-[0_0_0_1px_var(--line)]"
          >
            <span className="min-w-0 truncate">{item.name}</span>
            <span className={`${FIGURE} min-w-0 truncate text-xs text-[var(--ink-2)]`}>{item.barcode ?? ""}</span>
            <span className="text-xs text-[var(--ink-2)]">{item.unit ?? ""}</span>
            <span className={`${FIGURE} text-right text-sm`}>{item.price == null ? "" : usd(item.price)}</span>
          </div>
        ))}
        {drafts.map((draft, index) => (
          <label
            key={`${draft.name}-${index}`}
            className="grid cursor-pointer grid-cols-[1fr_7rem_4rem_5rem] items-center gap-2 rounded-[7px] bg-[var(--tray)] px-3 py-2 shadow-[0_0_0_1px_var(--line)]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <input
                type="checkbox"
                checked={draft.chosen}
                onChange={(event) =>
                  setDrafts((current) =>
                    current.map((row, at) => (at === index ? { ...row, chosen: event.target.checked } : row)),
                  )
                }
              />
              <span className="min-w-0 truncate">{draft.name}</span>
            </span>
            <span className={`${FIGURE} min-w-0 truncate text-xs text-[var(--ink-2)]`}>{draft.barcode}</span>
            <span className="text-xs text-[var(--ink-2)]">{draft.unit}</span>
            <span className={`${FIGURE} text-right text-sm`}>{draft.price === "" ? "" : `US$ ${draft.price}`}</span>
          </label>
        ))}
      </div>

      <SaveError error={error} />
      <button
        type="button"
        disabled={busy || chosen.length === 0}
        onClick={() => void saveChosen()}
        className="h-9 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)]"
      >
        Save {chosen.length > 0 ? chosen.length : ""} product{chosen.length === 1 ? "" : "s"}
      </button>
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * 4 · Tills and payments (SU-Retail-3)
 * ---------------------------------------------------------------------- */

export type RetailTillsInitial = {
  register: { id: string; name: string } | null;
  methods: {
    cashUsd: boolean;
    cashZig: boolean;
    card: boolean;
    ecocash: boolean;
    ecocashMerchantCode: string | null;
  };
};

export function RetailTillsScreen({ initial }: { initial: RetailTillsInitial }) {
  const { save, busy, error } = useStepSave();
  const [name, setName] = React.useState(initial.register?.name ?? "Till 1");
  const [cashUsd, setCashUsd] = React.useState(initial.methods.cashUsd);
  const [cashZig, setCashZig] = React.useState(initial.methods.cashZig);
  const [card, setCard] = React.useState(initial.methods.card);
  const [ecocash, setEcocash] = React.useState(initial.methods.ecocash);
  const [merchant, setMerchant] = React.useState(initial.methods.ecocashMerchantCode ?? "");

  const saveTill = () =>
    void save({
      step: "tills",
      name,
      methods: {
        cashUsd,
        cashZig,
        card,
        ecocash,
        ecocashMerchantCode: merchant.trim() || null,
      },
    });

  const method = (
    label: string,
    checked: boolean,
    set: (value: boolean) => void,
    extra?: React.ReactNode,
  ) => (
    <label className="flex items-center gap-3 rounded-[7px] px-3 py-2 shadow-[0_0_0_1px_var(--line)]">
      <input type="checkbox" checked={checked} onChange={(event) => set(event.target.checked)} />
      <span className="min-w-0 flex-1 text-sm font-medium">{label}</span>
      {extra}
    </label>
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-2)]">Set up the till</p>
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">Till name</span>
        <input className={FIELD} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <p className={`${FIGURE} text-xs text-[var(--ink-3)]`}>
        {initial.register ? "Paired" : "Pairs on save"} · Print a test slip
      </p>

      <fieldset className="space-y-1.5">
        <legend className="block text-sm font-medium">Payment methods</legend>
        {method("Cash, US$", cashUsd, setCashUsd)}
        {method("Cash, ZWG", cashZig, setCashZig)}
        {method(
          "EcoCash",
          ecocash,
          setEcocash,
          ecocash ? (
            <span className="flex items-center gap-2">
              <span className="text-xs text-[var(--ink-3)]">Merchant number</span>
              <input
                className="h-8 w-28 rounded-[7px] bg-[var(--surface)] px-2 text-sm shadow-[0_0_0_1px_var(--line)]"
                value={merchant}
                inputMode="numeric"
                placeholder="771234"
                onChange={(event) => setMerchant(event.target.value)}
              />
            </span>
          ) : null,
        )}
        {method("Card", card, setCard)}
      </fieldset>

      {/* The board draws it, and its own words say it can wait (SU-Retail-3). */}
      <div className="flex items-center justify-between rounded-[7px] px-3 py-2 shadow-[0_0_0_1px_var(--line)]">
        <span className="text-sm font-medium">Fiscal device</span>
        <span className="flex items-center gap-3">
          <span className="text-xs text-[var(--ink-3)]">Not connected</span>
          <Link
            href="/retail/fiscal"
            className="h-8 rounded-[7px] px-3 text-sm text-[var(--ink-2)] shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
          >
            Connect
          </Link>
        </span>
      </div>
      <p className="text-xs text-[var(--ink-3)]">
        Fiscal device and EcoCash number can wait for Home — this step is done when the till is paired.
      </p>

      <SaveError error={error} />
      <button
        type="button"
        disabled={busy || !name.trim()}
        onClick={saveTill}
        className="h-9 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)]"
      >
        Save the till
      </button>
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * 5 · Staff and PINs (SU-Retail-4)
 * ---------------------------------------------------------------------- */

export type RetailStaffInitial = {
  people: Array<{ id: string; name: string; role: string; pinSet: boolean }>;
};

const ROLE_LABELS: Record<string, string> = { CLERK: "Cashier", MANAGER: "Manager" };
const roleLabel = (role: string) => ROLE_LABELS[role] ?? role;

export function RetailStaffScreen({ initial }: { initial: RetailStaffInitial }) {
  const { save, busy, error } = useStepSave();
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState("CLERK");
  const [pin, setPin] = React.useState("");

  /** Rule 02: "Add a person" saves the person and their PIN as you go. */
  const addPerson = async () => {
    if (!name.trim() || !/^\d{4}$/.test(pin)) return;
    const out = await save({ step: "staff", person: { name: name.trim(), role }, pin });
    if (out) {
      setName("");
      setPin("");
      setRole("CLERK");
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-2)]">Who works the till?</p>

      <div className="space-y-0.5">
        <div className="grid grid-cols-[1fr_6rem_5rem] gap-2 px-3 text-xs text-[var(--ink-3)]">
          <span>Name</span>
          <span>Role</span>
          <span>PIN</span>
        </div>
        {initial.people.map((person) => (
          <div
            key={person.id}
            className="grid grid-cols-[1fr_6rem_5rem] items-center gap-2 rounded-[7px] px-3 py-2 shadow-[0_0_0_1px_var(--line)]"
          >
            <span className="min-w-0 truncate">{person.name}</span>
            <span className="text-xs text-[var(--ink-2)]">{roleLabel(person.role)}</span>
            <span className={`${FIGURE} text-xs`}>
              {person.pinSet ? (
                <span>
                  •••• <span className="text-[var(--ink-3)]">PIN set</span>
                </span>
              ) : (
                <span className="text-[var(--ink-3)]">No PIN</span>
              )}
            </span>
          </div>
        ))}
      </div>

      <div className="grid gap-2 rounded-[8px] p-3 shadow-[0_0_0_1px_var(--line)] sm:grid-cols-[1fr_8rem_6rem_auto]">
        <label className="space-y-1.5">
          <span className="block text-sm font-medium">Name</span>
          <input className={FIELD} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className="block text-sm font-medium">Role</span>
          <select
            className={FIELD}
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="CLERK">Cashier</option>
            <option value="MANAGER">Manager</option>
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="block text-sm font-medium">PIN</span>
          <input
            className={FIELD}
            value={pin}
            inputMode="numeric"
            maxLength={4}
            placeholder="••••"
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
          />
        </label>
        <span className="flex items-end">
          <button
            type="button"
            disabled={busy || !name.trim() || !/^\d{4}$/.test(pin)}
            onClick={() => void addPerson()}
            className="h-9 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)]"
          >
            Add a person
          </button>
        </span>
      </div>

      <SaveError error={error} />
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * 6 · A test sale (SU-Retail-4/5, rule 06)
 * ---------------------------------------------------------------------- */

export type RetailTestSaleInitial = {
  /** The priced products there are to ring. */
  priced: Array<{ id: string; name: string; price: number }>;
  /** The shop's name, for the receipt's head (SU-Retail-4). */
  shopName: string;
};

export function RetailTestSaleScreen({ initial }: { initial: RetailTestSaleInitial }) {
  const { save, busy, error } = useStepSave();
  const [quantities, setQuantities] = React.useState<Record<string, string>>({});
  const [cash, setCash] = React.useState("");
  const [receipt, setReceipt] = React.useState<{ total: number; change: number } | null>(null);

  const quantityOf = (id: string) => {
    const typed = quantities[id] ?? "";
    const parsed = Number(typed);
    return typed.trim() !== "" && Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  const lines = initial.priced
    .map((product) => ({ ...product, quantity: quantityOf(product.id) }))
    .filter((line) => line.quantity > 0);
  const localTotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);

  /** "Ring one test sale": POST, then draw the receipt the board draws. */
  const ring = async () => {
    if (lines.length === 0) return;
    const out = await save({
      step: "test-sale",
      lines: lines.map((line) => ({ productId: line.id, quantity: line.quantity })),
      cashGiven: cash.trim() === "" ? null : Number(cash),
    });
    if (out) setReceipt({ total: Number(out.total), change: Number(out.change) });
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-2)]">Ring one test sale</p>

      <div className="space-y-0.5">
        {initial.priced.map((product) => (
          <div
            key={product.id}
            className="grid grid-cols-[1fr_6rem_4rem] items-center gap-2 rounded-[7px] px-3 py-2 shadow-[0_0_0_1px_var(--line)]"
          >
            <span className="min-w-0 truncate">{product.name}</span>
            <span className={`${FIGURE} text-right text-sm`}>{usd(product.price)}</span>
            <input
              className="h-8 w-full rounded-[7px] bg-[var(--surface)] px-2 text-center text-sm shadow-[0_0_0_1px_var(--line)]"
              value={quantities[product.id] ?? ""}
              inputMode="numeric"
              placeholder="0"
              onChange={(event) =>
                setQuantities((current) => ({
                  ...current,
                  [product.id]: event.target.value.replace(/[^\d.]/g, "").slice(0, 5),
                }))
              }
            />
          </div>
        ))}
      </div>

      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">Cash</span>
        <input
          className={`${FIELD} ${FIGURE} max-w-32`}
          value={cash}
          inputMode="decimal"
          placeholder={localTotal > 0 ? localTotal.toFixed(2) : "5.00"}
          onChange={(event) => setCash(event.target.value.replace(/[^\d.]/g, ""))}
        />
      </label>

      <SaveError error={error} />
      <button
        type="button"
        disabled={busy || lines.length === 0}
        onClick={() => void ring()}
        className="h-9 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)]"
      >
        Ring the test sale
      </button>

      {/* The receipt, as the board draws it (SU-Retail-4) — a test, printed as one. */}
      {receipt ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-[var(--ok)]">Test sale recorded</p>
          <div className={`${FIGURE} w-full max-w-[320px] space-y-1 rounded-[8px] bg-[var(--surface)] p-4 text-sm shadow-[0_0_0_1px_var(--line)]`}>
            <p className="text-center font-semibold tracking-wide">{initial.shopName.toUpperCase()}</p>
            <p className="text-center text-xs text-[var(--ink-2)]">Test sale</p>
            <div className="my-2 shadow-[0_1px_0_var(--line)]" />
            {lines.map((line) => (
              <div key={line.id} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">{line.name}</span>
                <span>{(line.price * line.quantity).toFixed(2)}</span>
              </div>
            ))}
            <div className="my-2 shadow-[0_1px_0_var(--line)]" />
            <div className="flex justify-between gap-3 font-medium">
              <span>Total</span>
              <span>{usd(receipt.total)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span>Cash</span>
              <span>{cash.trim() !== "" ? Number(cash).toFixed(2) : receipt.total.toFixed(2)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span>Change</span>
              <span>{receipt.change.toFixed(2)}</span>
            </div>
            <p className="pt-2 text-center font-semibold">Not a fiscal receipt</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * Done (SU-Retail-5)
 * ---------------------------------------------------------------------- */

export type RetailDoneSummary = {
  /** The workspace's name, for the card's own head ("Hillside Grocers is ready to sell"). */
  workspaceName: string;
  shopType: string | null;
  shopName: string | null;
  shopTown: string | null;
  products: { total: number; priced: number } | null;
  /** The board's own line: "Till 1, cash and EcoCash". */
  till: string | null;
  staffWithPins: number | null;
  testSaleRung: boolean;
};

export function RetailDoneCard({ summary }: { summary: RetailDoneSummary }) {
  const line = (label: string, value: string) => (
    <div className="flex justify-between gap-3 rounded-[7px] px-3 py-2 shadow-[0_0_0_1px_var(--line)]">
      <span className="text-xs text-[var(--ink-3)]">{label}</span>
      <span className="min-w-0 truncate text-sm">{value}</span>
    </div>
  );

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight">{summary.workspaceName} is ready to sell</h2>
      <div className="space-y-1">
        {summary.shopType ? line("Shop type", summary.shopType) : null}
        {summary.shopName || summary.shopTown
          ? line("Your shop", [summary.shopName, summary.shopTown].filter(Boolean).join(", "))
          : null}
        {summary.products ? line("Products", `${summary.products.total}, ${summary.products.priced} priced`) : null}
        {summary.till ? line("Till", summary.till) : null}
        {summary.staffWithPins != null ? line("Staff", `${summary.staffWithPins} with PINs`) : null}
        {line("Test sale", summary.testSaleRung ? "Rung and printed" : "Not rung yet")}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link
          href="/retail"
          className="inline-flex h-9 items-center rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)]"
        >
          Open the till
        </Link>
        <Link
          href="/retail/products"
          className="inline-flex h-9 items-center rounded-[8px] px-4 text-sm shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
        >
          Add more products
        </Link>
        <Link
          href="/"
          className="inline-flex h-9 items-center rounded-[8px] px-4 text-sm shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
        >
          Go to Home
        </Link>
      </div>
    </div>
  );
}