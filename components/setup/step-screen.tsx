"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

/**
 * The setup steps' fields (rule 03: ask only what the first trade needs).
 *
 * The quick forms are the fields the code can store today (SU-Gaps); the
 * deep ones — the catalogue, the tills, the staff — link to their own
 * surfaces, exactly the routes the boards' Route column names.
 */

/** Shop type (SU-Retail-1): the licence class the profile drives. */
export const SHOP_TYPE_CHOICES = [
  { id: "GROCERY", label: "Grocery" },
  { id: "HARDWARE", label: "Hardware" },
  { id: "PHARMACY", label: "Pharmacy" },
  { id: "CLOTHING", label: "Clothing" },
  { id: "BOTTLE_STORE", label: "Bottle store" },
  { id: "GENERAL_DEALER", label: "General dealer" },
];

/** What a step's content is: a quick form, or a link to its own surface. */
export type StepScreen =
  | { kind: "shop-type"; chosen: string | null }
  | { kind: "your-shop"; name: string; town: string; phone: string; address: string; receiptFooter: string }
  | { kind: "link"; label: string; href: string; words: string };

export function StepScreen({ screen }: { screen: StepScreen }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [shopType, setShopType] = React.useState(screen.kind === "shop-type" ? screen.chosen : null);
  const [shopName, setShopName] = React.useState(screen.kind === "your-shop" ? screen.name : "");
  const [town, setTown] = React.useState(screen.kind === "your-shop" ? screen.town : "");
  const [phone, setPhone] = React.useState(screen.kind === "your-shop" ? screen.phone : "");
  const [address, setAddress] = React.useState(screen.kind === "your-shop" ? screen.address : "");
  const [receiptFooter, setReceiptFooter] = React.useState(screen.kind === "your-shop" ? screen.receiptFooter : "");

  /** Everything saves as you go (rule 02): the save refreshes the reads. */
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fetchJson("/api/setup/step", { method: "POST", body: JSON.stringify(body) });
      router.refresh();
    } catch (failure) {
      setError(getApiErrorMessage(failure, "The step did not save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  if (screen.kind === "shop-type") {
    return (
      <div className="space-y-4">
        <p className="text-sm text-[var(--ink-2)]">What kind of shop is it?</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {SHOP_TYPE_CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              aria-pressed={shopType === choice.id}
              onClick={() => setShopType(choice.id)}
              className={
                shopType === choice.id
                  ? "h-10 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)]"
                  : "h-10 rounded-[8px] px-4 text-sm shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
              }
            >
              {choice.label}
            </button>
          ))}
        </div>
        {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
        <button
          type="button"
          disabled={busy || !shopType}
          onClick={() => void save({ step: "shop-type", businessType: shopType })}
          className="h-9 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)]"
        >
          Continue
        </button>
      </div>
    );
  }

  if (screen.kind === "your-shop") {
    return (
      <div className="space-y-4">
        <p className="text-sm text-[var(--ink-2)]">Tell us about the shop</p>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Shop name</span>
          <input
            className="h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 shadow-[0_0_0_1px_var(--line)]"
            value={shopName}
            onChange={(event) => setShopName(event.target.value)}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Town</span>
          <input
            className="h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 shadow-[0_0_0_1px_var(--line)]"
            value={town}
            onChange={(event) => setTown(event.target.value)}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Phone</span>
          <input
            className="h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 shadow-[0_0_0_1px_var(--line)]"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Address</span>
          <input
            className="h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 shadow-[0_0_0_1px_var(--line)]"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
        </label>
        <label className="block space-y-1.5">
          {/* SU-Retail-1: "Message at the foot of the slip" — the receipt footer. */}
          <span className="block text-sm font-medium">Message at the foot of the slip</span>
          <input
            className="h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 shadow-[0_0_0_1px_var(--line)]"
            value={receiptFooter}
            onChange={(event) => setReceiptFooter(event.target.value)}
          />
        </label>
        {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
        <button
          type="button"
          disabled={busy || !shopName.trim()}
          onClick={() =>
            void save({ step: "your-shop", name: shopName, town, phone, address, receiptFooter })
          }
          className="h-9 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)]"
        >
          Continue
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--ink-2)]">{screen.words}</p>
      <Link
        href={screen.href}
        className="inline-flex h-9 items-center rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)]"
      >
        {screen.label}
      </Link>
    </div>
  );
}