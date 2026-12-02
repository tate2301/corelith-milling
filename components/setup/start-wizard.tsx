"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

/**
 * The Start flow (SU-Start): three steps before any track.
 *
 * 1. **What you run** — which of the seven the workspace does now; the picks
 *    become the workspace's own verticals.
 * 2. **The business** — name, prices' currency, VAT registration, the tax
 *    numbers.
 * 3. **Your plan** — the tracks the picks leave, each with its steps and its
 *    time; "Start with the shop" opens the first.
 *
 * The frame is the setup frame's own measures: the 56px bar (workspace left,
 * Save and exit right), one 720px column, the foot's Saved / Back / primary.
 * On a phone: 52px bar, one column at 16px sides, the primary full width.
 */

const PICKS: Array<{ id: string; label: string; words: string }> = [
  { id: "shop", label: "Shop", words: "Sell at a till" },
  { id: "payroll", label: "Payroll", words: "Pay staff" },
  { id: "school", label: "School", words: "Fees and registers" },
  { id: "gold", label: "Gold mine", words: "Pours and dispatch" },
  { id: "workshop", label: "Workshop", words: "Job cards" },
  { id: "sales", label: "Sales", words: "Pipeline, leads, customers" },
  { id: "general", label: "Stock and finance", words: "Stock, invoices" },
];

type Currency = "USD" | "ZWG" | "BOTH";

export function StartWizard({
  workspaceName,
  plan,
}: {
  workspaceName: string;
  /** Step 3's own rows: the tracks the workspace runs, each with steps and time. */
  plan: Array<{ id: string; label: string; steps: number; minutes: number }>;
}) {
  const router = useRouter();
  const [step, setStep] = React.useState(1);
  const [savedAt, setSavedAt] = React.useState<string | null>(null);
  const [picks, setPicks] = React.useState<string[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  // Step 2's fields.
  const [legalName, setLegalName] = React.useState(workspaceName);
  const [currency, setCurrency] = React.useState<Currency>("USD");
  const [vatRegistered, setVatRegistered] = React.useState(false);
  const [vatNumber, setVatNumber] = React.useState("");
  const [taxNumber, setTaxNumber] = React.useState("");

  const noteSaved = () =>
    setSavedAt(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));

  /** Step 1's Continue: the picks become the workspace's own. */
  const pickVerticals = async () => {
    if (picks.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await fetchJson("/api/setup", { method: "POST", body: JSON.stringify({ verticals: picks }) });
      noteSaved();
      setStep(2);
    } catch (failure) {
      setError(getApiErrorMessage(failure, "The picks did not save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  /** Step 2's Continue: the business details. */
  const saveBusiness = async () => {
    setBusy(true);
    setError(null);
    try {
      await fetchJson("/api/setup/business", {
        method: "POST",
        body: JSON.stringify({ legalName, baseCurrency: currency, vatRegistered, vatNumber, taxNumber }),
      });
      noteSaved();
      setStep(3);
    } catch (failure) {
      setError(getApiErrorMessage(failure, "The business details did not save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  /** Step 3's "Start with the first" — the first track the picks left. */
  const startFirst = () => {
    const mine = plan.filter((track) => picks.includes(track.id));
    const first = mine[0] ?? plan[0];
    router.push(first ? `/setup/${first.id}` : "/setup");
  };

  return (
    <div className="flex h-[100dvh] flex-col bg-[var(--ground)] text-[13px] text-[var(--ink)]">
      {/* The bar: workspace left, Save and exit right (phone: Step N of 3). */}
      <header className="flex h-14 flex-none items-center justify-between px-6 shadow-[inset_0_-1px_0_var(--line)] max-[719px]:h-[52px] max-[719px]:px-4">
        <b className="truncate text-[15px] font-semibold max-[719px]:hidden">{workspaceName}</b>
        <span className="hidden font-mono text-xs text-[var(--ink-3)] max-[719px]:block">
          Step {step} of 3
        </span>
        <button
          type="button"
          onClick={() => router.push("/")}
          className="rounded-[7px] px-3 py-1.5 text-sm font-medium text-[var(--ink-2)] hover:bg-[var(--tray)]"
        >
          Save and exit
        </button>
      </header>

      {/* One 720px column: a title, then the fields. Nothing else. */}
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] px-6 py-8 max-[719px]:px-4">
          {step === 1 ? (
            <section aria-labelledby="start-what">
              <p className="font-mono text-xs text-[var(--ink-3)]">Step 1 of 3 · What you run</p>
              <h1 id="start-what" className="mt-1 text-xl font-semibold tracking-tight">
                What does the business do?
              </h1>
              <ul className="mt-6 space-y-1">
                {PICKS.map((pick) => {
                  const chosen = picks.includes(pick.id);
                  return (
                    <li key={pick.id}>
                      <button
                        type="button"
                        aria-pressed={chosen}
                        onClick={() =>
                          setPicks((current) =>
                            chosen ? current.filter((id) => id !== pick.id) : [...current, pick.id],
                          )
                        }
                        className="flex w-full items-center gap-3 rounded-[8px] px-3 py-2.5 text-left shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
                      >
                        <span
                          aria-hidden="true"
                          className={
                            chosen
                              ? "grid size-5 flex-none place-items-center rounded-[5px] bg-[var(--action-fill)] text-[var(--on-action)]"
                              : "grid size-5 flex-none place-items-center rounded-[5px] shadow-[0_0_0_1px_var(--line)]"
                          }
                        >
                          {chosen ? "✓" : ""}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{pick.label}</span>
                          <span className="block text-xs text-[var(--ink-3)]">{pick.words}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : step === 2 ? (
            <section aria-labelledby="start-business">
              <p className="font-mono text-xs text-[var(--ink-3)]">Step 2 of 3 · Your business</p>
              <h1 id="start-business" className="mt-1 text-xl font-semibold tracking-tight">
                The business
              </h1>
              <div className="mt-6 space-y-5">
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Business name</span>
                  <input
                    className="h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 shadow-[0_0_0_1px_var(--line)]"
                    value={legalName}
                    onChange={(event) => setLegalName(event.target.value)}
                  />
                </label>
                <fieldset className="space-y-1.5">
                  <legend className="block text-sm font-medium">Prices are in</legend>
                  <div className="flex gap-2">
                    {(["USD", "ZWG", "BOTH"] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={currency === option}
                        onClick={() => setCurrency(option)}
                        className={
                          currency === option
                            ? "h-8 rounded-[7px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)]"
                            : "h-8 rounded-[7px] px-4 text-sm shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
                        }
                      >
                        {option === "BOTH" ? "Both" : option === "ZWG" ? "ZWG" : "US$"}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={vatRegistered}
                    onChange={(event) => setVatRegistered(event.target.checked)}
                  />
                  <span className="text-sm font-medium">Registered for VAT</span>
                </label>
                {vatRegistered ? (
                  <label className="block space-y-1.5">
                    <span className="block text-sm font-medium">VAT number</span>
                    <input
                      className="h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 font-mono text-sm shadow-[0_0_0_1px_var(--line)]"
                      value={vatNumber}
                      onChange={(event) => setVatNumber(event.target.value)}
                    />
                  </label>
                ) : null}
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Tax number</span>
                  <input
                    className="h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 font-mono text-sm shadow-[0_0_0_1px_var(--line)]"
                    value={taxNumber}
                    onChange={(event) => setTaxNumber(event.target.value)}
                  />
                </label>
              </div>
            </section>
          ) : (
            <section aria-labelledby="start-plan">
              <p className="font-mono text-xs text-[var(--ink-3)]">Step 3 of 3 · Your plan</p>
              <h1 id="start-plan" className="mt-1 text-xl font-semibold tracking-tight">
                Your setup
              </h1>
              <ul className="mt-6 space-y-1">
                {plan
                  .filter((track) => picks.includes(track.id))
                  .map((track) => (
                    <li
                      key={track.id}
                      className="flex items-center justify-between rounded-[8px] px-3 py-2.5 shadow-[0_0_0_1px_var(--line)]"
                    >
                      <span className="font-medium">{track.label}</span>
                      <span className="font-mono text-xs text-[var(--ink-3)]">
                        {track.steps} steps · {track.minutes} min
                      </span>
                    </li>
                  ))}
              </ul>
            </section>
          )}
          {error ? <p className="mt-4 text-sm text-[var(--bad)]">{error}</p> : null}
        </div>
      </main>

      {/* The foot: Saved left; Back and the primary right. */}
      <footer className="flex h-16 flex-none items-center justify-between gap-3 px-6 shadow-[inset_0_1px_0_var(--line)] max-[719px]:h-auto max-[719px]:flex-col-reverse max-[719px]:gap-2 max-[719px]:p-3">
        <p className="font-mono text-xs text-[var(--ink-3)]" aria-live="polite">
          {savedAt ? `Saved ${savedAt}` : "Saved"}
        </p>
        <div className="flex items-center gap-2 max-[719px]:w-full max-[719px]:flex-col">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep(step - 1)}
              className="hidden h-8 rounded-[7px] px-3 text-sm text-[var(--ink-2)] hover:bg-[var(--tray)] sm:block"
            >
              Back
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy || (step === 1 && picks.length === 0) || (step === 2 && !legalName.trim())}
            onClick={() => (step === 1 ? void pickVerticals() : step === 2 ? void saveBusiness() : startFirst())}
            className="h-8 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)] max-[719px]:h-12 max-[719px]:w-full"
          >
            {step === 3
              ? `Start with the ${(plan.find((track) => picks.includes(track.id)) ?? plan[0])?.label.toLowerCase() ?? "first"}`
              : "Continue"}
          </button>
        </div>
      </footer>
    </div>
  );
}