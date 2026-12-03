"use client";

import * as React from "react";
import { useSession } from "next-auth/react";

import { Button } from "@/components/workspace/button";
import { isSubscriptionReadOnly } from "@/lib/platform/subscription-claims";

/**
 * The settings save bar, in the app bar (SE-detail, SE-bar): the page's own
 * Discard and Save at the top, in the boards' states —
 *
 *   - nothing changed: Discard, Save (Ctrl S beside it)
 *   - two changes:    Discard (Esc), Save 2 changes (Ctrl S)
 *   - saving:          Discard, Saving…
 *   - saved:           Saved 09:14
 *   - not saved:       Not saved, no connection · Discard · Try again · Ctrl S
 *   - view only:       View only
 *
 * Ctrl S saves and Esc discards, wherever the focus is (the boards' keys).
 * "Saved" holds for a minute, then the page's clean line takes over — the
 * frame keeps that line at the foot.
 */
export type SettingsSaveToolsState = {
  /** Fields that differ from what is saved; 0 is clean. */
  count: number;
  saving: boolean;
  /** When this person last saved, on this page load. */
  savedAt: number | null;
  /** Within the stamp's minute — the frame's own clock, so this stays pure. */
  justSaved?: boolean;
  /** What a refused save said ("Not saved, no connection"). */
  error?: string | null;
  /** The downgrade retention surface (SE-locked): reads, never writes. */
  viewOnly?: boolean;
  onDiscard: () => void;
  onSave: () => void;
};

const clock = (at: number) =>
  new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function SettingsSaveTools(state: SettingsSaveToolsState) {
  const { count, saving, savedAt, justSaved, error, viewOnly, onDiscard, onSave } = state;

  // The downgrade retention surface (SE-locked): a period-ended subscription
  // reads, never writes — the bar says so.
  const { data: session } = useSession();
  const claims = session?.user as { subscriptionHealth?: string | null; tenantStatus?: string | null } | undefined;
  const downgraded = isSubscriptionReadOnly({
    subscriptionHealth: claims?.subscriptionHealth,
    tenantStatus: claims?.tenantStatus,
  });
  const readsOnly = Boolean(viewOnly) || downgraded;

  // Ctrl S saves; Esc discards — wherever the focus is.
  React.useEffect(() => {
    if (readsOnly) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!saving && count > 0) onSave();
        return;
      }
      if (event.key === "Escape" && count > 0) {
        event.preventDefault();
        onDiscard();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, saving, readsOnly, onDiscard, onSave]);

  if (readsOnly) {
    return (
      <span className="text-sm font-medium text-muted-foreground" role="status">
        View only
      </span>
    );
  }
  // A moment ago this page saved: the stamp, mono, then the clean line returns.
  if (!saving && count === 0 && !error && savedAt !== null && justSaved) {
    return (
      <span className="font-mono text-sm" role="status">
        Saved {clock(savedAt)}
      </span>
    );
  }
  if (error) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="alert">
        <span className="text-sm text-destructive">Not saved, no connection</span>
        <Button size="bar" onClick={onDiscard}>
          Discard
        </Button>
        <Button size="bar" variant="primary" onClick={onSave}>
          Try again
        </Button>
        <kbd aria-label="Save" className="text-sm text-muted-foreground">
          Ctrl S
        </kbd>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="bar" onClick={onDiscard} disabled={saving}>
        Discard
        {count > 0 ? <kbd aria-hidden="true">Esc</kbd> : null}
      </Button>
      <Button size="bar" variant="primary" busy={saving} disabled={!saving && count === 0} onClick={onSave}>
        {saving ? "Saving" : count > 0 ? `Save ${count} ${count === 1 ? "change" : "changes"}` : "Save"}
      </Button>
      {!saving && count > 0 ? (
        <kbd aria-label="Save" className="text-sm text-muted-foreground">
          Ctrl S
        </kbd>
      ) : null}
    </div>
  );
}
