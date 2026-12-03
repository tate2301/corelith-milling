"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { SetupTrackState } from "@/lib/setup/tracks";

/**
 * The setup frame (SU-Principles: The frame).
 *
 * Desktop — a 56px top bar (workspace on the left, **Save and exit** on the
 * right), a 280px aside of every step with its time (a done step shows its
 * result), one 720px column (a title, then the fields — nothing else), and a
 * 64px foot: **Saved** on the left, Back, **Skip for now** and the primary on
 * the right.
 *
 * Phone — a 52px bar (back, "Step 2 of 6" and the step name, close), a
 * progress rail under it, one column with 16px sides, and the primary full
 * width at 48px.
 *
 * Rules 02 and 08 live here: everything saves as you go (the fields write
 * their own records; nothing is held on the screen), and **Skip is always
 * there, and leaving is never lost** — Save and exit goes to the hub, which
 * keeps what is left until it is done. Rule 03: the step asks only what the
 * first trade needs.
 */

/** The frame's state, keyed to the resume deep link (`?step=`). */
export type SetupFrameStep = {
  id: string;
  label: string;
  /** "Step 2 of 6" — the phone bar's words. */
  index: number;
  total: number;
};

export function SetupFrame({
  track,
  workspaceName,
  initialStepId,
  children,
}: {
  track: SetupTrackState;
  workspaceName: string;
  /** Where resume left off (`?step=`) — the first step not done, without one. */
  initialStepId?: string | null;
  /** The step's fields (rule 03: only what the first trade needs). */
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [savedAt, setSavedAt] = React.useState<string | null>(null);

  const steps = track.steps.map((step, index) => ({
    ...step,
    index,
    total: track.steps.length,
  }));
  const initial =
    steps.find((step) => step.id === initialStepId) ??
    steps.find((step) => !step.done) ??
    steps[steps.length - 1]!;
  const [current, setCurrent] = React.useState(initial);

  /** The step is the URL (rule 08): leaving is never lost, and a step is sendable. */
  const goTo = (step: (typeof steps)[number]) => {
    setCurrent(step);
    router.replace(`/setup/${track.id}?step=${step.id}`, { scroll: false });
  };

  /** Everything saves as you go (rule 02): the foot's Saved, with its time. */
  const noteSaved = React.useCallback(() => {
    setSavedAt(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
  }, []);

  /** Save and exit: to the hub, which keeps what is left (rule 08). */
  const saveAndExit = () => {
    noteSaved();
    router.push("/setup");
  };

  const back = () => {
    const previous = steps
      .slice(0, current.index)
      .reverse()
      .find((step) => !step.done);
    if (previous) goTo(previous);
  };

  const skip = () => {
    const next = steps
      .slice(current.index + 1)
      .find((step) => !step.done);
    if (next) goTo(next);
    else router.push("/setup");
  };

  const primary = () => {
    noteSaved();
    const next = steps.slice(current.index + 1).find((step) => !step.done);
    if (next) goTo(next);
    else router.push("/setup");
  };

  return (
    <div className="flex h-[100dvh] flex-col bg-[var(--ground)] text-[13px] text-[var(--ink)]">
      {/* The bar: 56px, workspace left, Save and exit right (phone: 52px,
          back, "Step 2 of 6" and the step name, close). */}
      <header className="flex h-14 flex-none items-center justify-between px-6 shadow-[inset_0_-1px_0_var(--line)] max-[719px]:h-[52px] max-[719px]:px-4">
        <div className="flex min-w-0 items-center gap-3 max-[719px]:hidden">
          <b className="truncate text-[15px] font-semibold">{workspaceName}</b>
        </div>
        <div className="hidden min-w-0 items-center gap-2 max-[719px]:flex">
          <button
            type="button"
            aria-label="Back"
            onClick={back}
            className="grid size-8 place-items-center rounded-[7px] text-[var(--ink-2)] hover:bg-[var(--tray)]"
          >
            ‹
          </button>
          <span className="font-mono text-xs text-[var(--ink-3)]">
            Step {current.index + 1} of {current.total}
          </span>
          <span className="truncate text-[15px] font-semibold">{current.label}</span>
        </div>
        <button
          type="button"
          onClick={saveAndExit}
          className="rounded-[7px] px-3 py-1.5 text-sm font-medium text-[var(--ink-2)] hover:bg-[var(--tray)] max-[719px]:hidden"
        >
          Save and exit
        </button>
        {/* SU-Principles (Phone): "52px: back, Step 2 of 6 and the step name,
            close" — a ✕, not the desktop words. */}
        <button
          type="button"
          aria-label="Close"
          onClick={saveAndExit}
          className="hidden grid size-8 place-items-center rounded-[7px] text-[var(--ink-3)] hover:bg-[var(--tray)] max-[719px]:grid"
        >
          ✕
        </button>
      </header>

      {/* SU-Principles (Phone): "A progress rail under the bar" — a strip
          under the 52px bar, filling as far as the current step. */}
      <div
        aria-hidden="true"
        className="hidden h-[3px] flex-none bg-[var(--tray)] max-[719px]:block"
      >
        <div
          className="h-full bg-[var(--action-fill)] transition-[width] duration-200"
          style={{ width: `${((current.index + 1) / current.total) * 100}%` }}
        />
      </div>

      <div className="flex min-h-0 flex-1">
        {/* The aside: every step with its time; a done step shows its result. */}
        <aside className="hidden w-[280px] flex-none overflow-y-auto border-r border-[var(--line)] p-4 max-[1099px]:hidden" aria-label="Steps">
          <p className="px-2 text-xs font-medium text-[var(--ink-3)]">
            {track.label} · {track.minutes} min
          </p>
          <ol className="mt-2 space-y-0.5">
            {steps.map((step) => (
              <li key={step.id}>
                <button
                  type="button"
                  onClick={() => goTo(step)}
                  className="flex w-full items-center gap-3 rounded-[7px] px-2 py-2 text-left hover:bg-[var(--hover)]"
                  aria-current={step.id === current.id ? "step" : undefined}
                >
                  <span
                    aria-hidden="true"
                    className={
                      step.done
                        ? "grid size-5 flex-none place-items-center rounded-full text-[var(--ok)]"
                        : "grid size-5 flex-none place-items-center rounded-full border text-[var(--faint)]"
                    }
                  >
                    {step.done ? "✓" : step.index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{step.label}</span>
                    <span className="block truncate text-xs text-[var(--ink-3)]">
                      {/* SU-Principles: "a done step shows its result" — the
                          figure its records earned, not the word Done. */}
                      {step.done
                        ? (step.figure ?? "Done")
                        : step.blocked
                          ? `Needs ${step.blocked.who}`
                          : `${step.minutes} min`}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </aside>

        {/* The step: one 720px column — a title, then the fields. Nothing else. */}
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[720px] px-6 py-8 max-[719px]:px-4">
            <h1 className="text-xl font-semibold tracking-tight">{current.label}</h1>
            {current.blocked ? (
              <p className="mt-2 text-sm text-[var(--ink-2)]">
                {current.blocked.reason} — ask {current.blocked.who}.
              </p>
            ) : null}
            <div className="mt-6">{children}</div>
          </div>
        </main>
      </div>

      {/* The foot: 64px — Saved on the left; Back, Skip for now and the
          primary on the right. Phone: the primary full width at 48px. */}
      <footer className="flex h-16 flex-none items-center justify-between gap-3 px-6 shadow-[inset_0_1px_0_var(--line)] max-[719px]:h-auto max-[719px]:flex-col-reverse max-[719px]:gap-2 max-[719px]:p-3">
        <p className="font-mono text-xs text-[var(--ink-3)]" aria-live="polite">
          {savedAt ? `Saved ${savedAt}` : "Saved"}
        </p>
        <div className="flex items-center gap-2 max-[719px]:w-full max-[719px]:flex-col">
          <button
            type="button"
            onClick={back}
            className="hidden h-8 rounded-[7px] px-3 text-sm text-[var(--ink-2)] hover:bg-[var(--tray)] sm:block"
          >
            Back
          </button>
          <button
            type="button"
            onClick={skip}
            className="h-8 rounded-[7px] px-3 text-sm text-[var(--ink-2)] hover:bg-[var(--tray)] max-[719px]:h-11 max-[719px]:w-full max-[719px]:text-center"
          >
            {/* SU-Phone: the phone says "Skip", and stacks it full width over
                the primary. */}
            <span className="max-[719px]:hidden">Skip for now</span>
            <span className="hidden max-[719px]:inline">Skip</span>
          </button>
          <button
            type="button"
            onClick={primary}
            className="h-8 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] max-[719px]:h-12 max-[719px]:w-full"
          >
            {current.index + 1 === current.total ? "Done" : "Continue"}
          </button>
        </div>
      </footer>
    </div>
  );
}