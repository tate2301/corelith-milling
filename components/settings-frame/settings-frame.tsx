"use client";

import "@/components/sheet-form/sheet-form.css";
import "./settings-frame.css";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { PageChrome, type PageCrumb } from "@/components/layout/page-chrome";
import { SettingsSaveTools } from "@/components/settings/save-tools";
import { SheetField } from "@/components/sheet-form/sheet-field";
import { MANAGEMENT_GROUPS } from "@/lib/nav/management";
import { Button } from "@/components/workspace/button";
import { ConfirmDialog } from "@/components/workspace/confirm-dialog";
import { Field } from "@/components/workspace/fields/field";
import { ReadValue } from "@/components/workspace/fields/read-value";
import { ApiError, fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { featureGrantHeld } from "@/lib/platform/feature-grants";
import { canRetailRoleDo, type RetailAction, type RetailResource } from "@/lib/retail/permission-matrix";
import {
  isSettingsFieldEditable,
  settingsPage,
  type SettingsPage,
  type SettingsResponse,
  type SettingsSaved,
} from "@/lib/retail/settings-pages";
import { cn } from "@/lib/utils";
import type { Ask } from "@/lib/workspace/ask";
import type { FieldSpec, SheetCtx, SheetCurrency } from "@/lib/workspace/sheet-kind";

import { SettingsActivity } from "./settings-activity";
import { SettingsAside } from "./settings-aside";
import {
  canChangeField,
  changedValues,
  checkBeforeSave,
  cleanLine,
  JUST_SAVED_MS,
  settingsQueryKey,
  shownSettingsSections,
  splitChanges,
} from "./model";
import { SaveBar } from "./save-bar";
import { useEmbeddedSettings } from "./settings-embedding";

/**
 * SettingsFrame — every settings page (00-foundations 5.10).
 *
 *   <SettingsFrame page="company" />
 *
 * Reads `GET /api/v2/retail/settings/<page>`, draws the page's sections with
 * the sheet's fields (5.7.4), and saves the changed fields with one `PATCH`
 * from the save bar at the foot of the form. The header carries the title
 * and "Activity"; the aside says what the page changes and who may. Fields a
 * real action of the page saves (the ZiG rate) go to its own endpoint first.
 * A field this role cannot change is drawn held (a switch, a segment, or any
 * field on a page it changes something on), else as `read`.
 */

const controlId = (fieldId: string) => `cx-set-${fieldId}`;

/** The form's id, for a header button that saves it (`form=`). */
const formId = (pageKey: string) => `cx-sf-form-${pageKey}`;

const noSubscription = () => () => {};

function focusField(fieldId: string) {
  const node = document.getElementById(controlId(fieldId));
  const target = node?.matches("input, textarea, button")
    ? node
    : node?.querySelector<HTMLElement>("input, textarea, button:not([disabled])");
  target?.focus();
}

/**
 * The breadcrumbs the boards draw on a settings page (SE-detail): Settings,
 * the Management group the page lives in, the page itself — "Settings / Shop
 * / Till rules".
 */
function settingsCrumbs(pathname: string, title: string): PageCrumb[] {
  const group = MANAGEMENT_GROUPS.find((candidate) =>
    candidate.items.some((item) =>
      [item.href, ...(item.match ?? [])].some(
        (href) => pathname === href.split("?")[0] || pathname.startsWith(`${href.split("?")[0]}/`),
      ),
    ),
  );
  return [
    { label: "Settings", href: "/management" },
    ...(group ? [{ label: group.label, href: `/management#${group.id}` }] : []),
    { label: title },
  ];
}

/**
 * The money a page's amounts are in: the shop's price currency when its
 * values carry it (`currency`, "US$" or "ZiG"), else US dollars. A field's
 * own `cur` (the ZiG rate) wins.
 */
function pageCurrency(values: Record<string, unknown>): SheetCurrency {
  return values.currency === "ZiG" ? "ZiG" : "US$";
}

/** "On", "Liquor store", "—": a value drawn as `read`. */
function ReadField({ field, value, values }: { field: FieldSpec; value: unknown; values: Record<string, unknown> }) {
  const hint = typeof field.h === "function" ? field.h(values) : field.h;
  const empty = value === null || value === undefined || value === "";
  return (
    <Field
      id={controlId(field.id)}
      label={field.lw?.(values) ?? field.l}
      hint={field.t === "toggle" || field.t === "seg" ? hint : undefined}
      nolabel={field.t === "cards"}
    >
      {(control) => {
        if (field.t === "photo") {
          return (
            <ReadValue id={control.id}>
              {typeof value === "string" && value ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- the tenant's uploaded logo, any origin, 28px */}
                  <img className="cx-sf-logo" src={value} alt="" />
                  Logo added
                </>
              ) : (
                <span className="cx-sf-empty">No logo yet</span>
              )}
            </ReadValue>
          );
        }
        const shown =
          field.t === "toggle"
            ? value === true
              ? "On"
              : "Off"
            : empty
              ? null
              : field.t === "money"
                ? `${field.cur ?? pageCurrency(values)} ${String(value)}`
                : field.t === "auto" && typeof value === "object"
                  ? // A picked option: the person or account by name.
                    String((value as { label?: unknown }).label ?? "")
                  : String(value);
        return (
          <ReadValue
            id={control.id}
            mono={field.mono || field.t === "money"}
            right={field.t === "money"}
            tone={field.t === "read" ? (typeof field.tone === "function" ? field.tone(values) : field.tone) : undefined}
            className={cn(field.t === "area" && "cx-read--area")}
          >
            {shown ?? <span className="cx-sf-empty">—</span>}
          </ReadValue>
        );
      }}
    </Field>
  );
}

function leaveAsk(count: number, title: string): Ask {
  return {
    title: "Leave without saving?",
    body: `${count} ${count === 1 ? "change" : "changes"} on ${title} ${count === 1 ? "is" : "are"} not saved.`,
    keep: "Keep editing",
    go: "Discard changes",
    fill: "bad",
  };
}

type FrameExtras = {
  /**
   * The page's own header buttons, before Activity ("Post now"); or drawn from
   * the values as the form has them now, once loaded ("Print a test receipt"),
   * with the form's id (a button with `form` and `type="submit"` saves it, as
   * "Connect" does), the unsaved changes and whether a save is under way.
   */
  actions?:
    | React.ReactNode
    | ((
        values: Record<string, unknown>,
        form: { formId: string; changes: Record<string, unknown>; saving: boolean },
      ) => React.ReactNode);
  /**
   * What the page draws live in its aside sections' slots, from the values as
   * the form has them now — saved, with what the person has typed over them
   * (the receipt preview follows the form as they type).
   */
  slots?: (values: Record<string, unknown>) => Record<string, React.ReactNode>;
};

export function SettingsFrame({ page: key, definition, ...extras }: { page: string; definition?: SettingsPage } & FrameExtras) {
  const page = definition ?? settingsPage(key);
  if (!page) throw new Error(`No settings page "${key}"`);
  return <Frame pageKey={key} page={page} {...extras} />;
}

function Frame({ pageKey, page, actions, slots }: { pageKey: string; page: SettingsPage } & FrameExtras) {
  const embedded = useEmbeddedSettings();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const role = session?.user?.role ?? "";

  // The server renders the loading state; so does the client's first render,
  // even when the page's values are already in the query cache.
  const hydrated = React.useSyncExternalStore(noSubscription, () => true, () => false);
  const query = useQuery({
    queryKey: settingsQueryKey(pageKey),
    queryFn: () => fetchJson<SettingsResponse>(`/api/v2/retail/settings/${encodeURIComponent(pageKey)}`),
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
  });

  // What the person has typed over what is saved; cleared by a save or Discard.
  const [draft, setDraft] = React.useState<Record<string, unknown>>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [barError, setBarError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [savedAt, setSavedAt] = React.useState<number | null>(null);
  const [now, setNow] = React.useState(() => new Date());
  const [leaving, setLeaving] = React.useState<string | null>(null);
  const [activityOpen, setActivityOpen] = React.useState(false);

  const saved = React.useMemo(() => query.data?.values ?? {}, [query.data]);
  const values = React.useMemo(() => ({ ...saved, ...draft }), [saved, draft]);
  const access = React.useMemo(
    () => ({
      canEdit: query.data?.canEdit ?? false,
      canAct: page.action ? canRetailRoleDo(role, page.action.can[0], page.action.can[1]) : false,
    }),
    [query.data?.canEdit, page.action, role],
  );
  // This role changes something here: the page, or its action's fields.
  const canEdit = access.canEdit || access.canAct;
  const changes = React.useMemo(() => changedValues(page, saved, values), [page, saved, values]);
  const count = Object.keys(changes).length;

  // "Saved just now." gives way to who changed it after a minute.
  React.useEffect(() => {
    if (savedAt === null) return;
    const timer = window.setTimeout(() => setNow(new Date()), JUST_SAVED_MS + 50);
    return () => window.clearTimeout(timer);
  }, [savedAt]);

  // Leaving with changes asks first: a link in the app, or the tab itself.
  React.useEffect(() => {
    if (count === 0) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaving(`${url.pathname}${url.search}${url.hash}`);
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [count]);

  const enabledFeatures = (session?.user as { enabledFeatures?: string[] } | undefined)?.enabledFeatures;
  const ctx = React.useMemo<SheetCtx>(
    () => ({
      params: new URLSearchParams(),
      id: null,
      user: { id: session?.user?.id ?? "", name: session?.user?.name ?? "", role },
      can: (resource, action) => {
        const byFeature = featureGrantHeld([resource, action], enabledFeatures, role);
        return byFeature ?? canRetailRoleDo(role, resource as RetailResource, action as RetailAction);
      },
    }),
    [session?.user?.id, session?.user?.name, enabledFeatures, role],
  );

  const setValue = (fieldId: string, value: unknown) => {
    setDraft((current) => ({ ...current, [fieldId]: value }));
    setBarError(null);
    setErrors((current) => {
      if (!(fieldId in current)) return current;
      const next = { ...current };
      delete next[fieldId];
      return next;
    });
  };

  const discard = () => {
    setDraft({});
    setErrors({});
    setBarError(null);
  };

  const save = async () => {
    if (saving || count === 0) return;
    const problems = checkBeforeSave(page, changes);
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      requestAnimationFrame(() => focusField(Object.keys(problems)[0]!));
      return;
    }
    setSaving(true);
    setBarError(null);
    const parts = splitChanges(page, changes);
    // The action's fields first: a page rule may need them (ZiG cash on needs a rate);
    // or last, when the action needs what the page saves (Connect needs the device ID).
    const actionSend =
      page.action && Object.keys(parts.action).length > 0
        ? [{ url: page.action.endpoint, method: "POST", changes: parts.action }]
        : [];
    const settingsSend =
      Object.keys(parts.settings).length > 0
        ? [{ url: `/api/v2/retail/settings/${encodeURIComponent(pageKey)}`, method: "PATCH", changes: parts.settings }]
        : [];
    const sends = page.action?.after ? [...settingsSend, ...actionSend] : [...actionSend, ...settingsSend];
    try {
      for (const send of sends) {
        const response = await fetch(send.url, {
          method: send.method,
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ changes: send.changes }),
        });
        const payload = (await response.json().catch(() => null)) as
          | (SettingsSaved & { error?: string; fieldErrors?: Record<string, string> })
          | null;
        if (!response.ok) {
          const fieldErrors = payload?.fieldErrors ?? {};
          if (response.status === 400 && Object.keys(fieldErrors).length > 0) {
            setErrors(fieldErrors);
            requestAnimationFrame(() => focusField(Object.keys(fieldErrors)[0]!));
          } else {
            setBarError(payload?.error ?? "Nothing was saved. Try again.");
          }
          return;
        }
        // What this send saved is saved, even if the next one is refused.
        queryClient.setQueryData<SettingsResponse>(settingsQueryKey(pageKey), (current) => ({
          canEdit: current?.canEdit ?? false,
          values: payload!.values,
          lastChanged: payload!.lastChanged,
        }));
        setDraft((current) => {
          const next = { ...current };
          for (const id of Object.keys(send.changes)) delete next[id];
          return next;
        });
      }
      for (const queryKey of page.invalidates ?? []) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
      setErrors({});
      setSavedAt(Date.now());
      setNow(new Date());
    } catch {
      setBarError("That did not reach the server. Nothing was saved; try again.");
    } finally {
      setSaving(false);
    }
  };

  const canReadActivity = canRetailRoleDo(role, "retail.activity", "view");
  const headerActions = (
    <>
      {hydrated && query.data && canEdit ? (
        <SettingsSaveTools
          count={count}
          saving={saving}
          savedAt={savedAt}
          justSaved={savedAt !== null && now.getTime() - savedAt < JUST_SAVED_MS}
          error={barError}
          onDiscard={discard}
          onSave={() => void save()}
        />
      ) : null}
      {typeof actions === "function"
        ? hydrated && query.data
          ? actions(values, { formId: formId(pageKey), changes, saving })
          : null
        : actions}
      {canReadActivity ? <Button onClick={() => setActivityOpen(true)}>History</Button> : null}
    </>
  );
  const pathname = usePathname();
  const crumbs = React.useMemo(() => settingsCrumbs(pathname, page.title), [pathname, page.title]);
  const chrome = embedded ? <div className="cx-sf-tools">{headerActions}</div> : <PageChrome title={page.title} crumbs={crumbs}>{headerActions}</PageChrome>;

  let body: React.ReactNode;
  if (!hydrated || query.isPending) {
    body = (
      <div aria-busy="true" aria-label="Loading">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="cx-sheet__section">
            <div className="cx-sf-skel" style={{ width: 160 }} />
            <div className="cx-sf-skel" />
          </div>
        ))}
      </div>
    );
  } else if (query.isError || !query.data) {
    body = (
      <p role="alert" className="cx-sf-state cx-sf-state--bad">
        {getApiErrorMessage(query.error, "These settings did not load.")}
        {!(query.error instanceof ApiError && query.error.status === 403) ? (
          <Button onClick={() => void query.refetch()}>Try again</Button>
        ) : null}
      </p>
    );
  } else {
    body = shownSettingsSections(page, values).map((section) => (
      <section key={section.title ?? section.fields[0]!.id} className="cx-sheet__section">
        {section.title ? <h3 className="cx-sheet__section-title">{section.title}</h3> : null}
        {section.note ? (
          <p className="cx-sf-note">
            {section.note.text}
            {section.note.link ? (
              <>
                {" "}
                <Link href={section.note.link.href}>{section.note.link.label}</Link>
              </>
            ) : null}
          </p>
        ) : null}
        <div className="sf-grid">
          {section.fields.filter((field) => !field.show || field.show(values, ctx)).map((field) => (
            <div key={field.id} className={field.half ? "sf-cell sf-cell--half" : "sf-cell"}>
              {canChangeField(page, access, field.id) ? (
                <SheetField
                  field={field}
                  controlId={controlId(field.id)}
                  ctx={ctx}
                  values={values}
                  currency={pageCurrency(values)}
                  error={errors[field.id]}
                  onChange={(value) => setValue(field.id, value)}
                />
              ) : isSettingsFieldEditable(page, field.id) &&
                (canEdit || field.t === "toggle" || field.t === "seg") ? (
                // Changed here, but not by this role: the control, held, so the page keeps its shape.
                <SheetField
                  field={{ ...field, disabled: () => true }}
                  controlId={controlId(field.id)}
                  ctx={ctx}
                  values={values}
                  currency={pageCurrency(values)}
                  onChange={() => {}}
                />
              ) : (
                <ReadField field={field} value={values[field.id]} values={values} />
              )}
            </div>
          ))}
        </div>
      </section>
    ));
  }

  const asideSlots = slots && hydrated && query.data ? slots(values) : undefined;

  const line = query.data
    ? cleanLine({ page, canEdit, lastChanged: query.data.lastChanged, savedAt, now })
    : null;

  return (
    <>
      {!embedded ? chrome : null}
      <div className={embedded ? "cx-sf cx-sf--embedded" : "cx-sf"}>
        {embedded ? chrome : null}
        <div className="cx-sf-body">
          <div className="cx-sf-main">
            <div className="cx-sf-scroll">
              <form
                id={formId(pageKey)}
                className="cx-sf-form"
                aria-label={page.title}
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                {body}
              </form>
              <SettingsAside sections={page.aside} under slots={asideSlots} />
            </div>
            {hydrated && query.data ? (
              // The bar's states moved to the app bar (SE-bar); the foot keeps
              // the clean line — who last changed the page, or who may.
              <SaveBar
                count={0}
                line={line}
                saving={saving}
                onDiscard={discard}
                onSave={() => void save()}
              />
            ) : null}
          </div>
          <SettingsAside sections={page.aside} slots={asideSlots} />
        </div>
      </div>
      {leaving !== null ? (
        <ConfirmDialog
          ask={leaveAsk(count, page.title)}
          open
          onOpenChange={(open) => {
            if (!open) setLeaving(null);
          }}
          onConfirm={() => {
            const href = leaving;
            discard();
            setLeaving(null);
            router.push(href);
          }}
        />
      ) : null}
      <SettingsActivity page={pageKey} title={page.title} open={activityOpen} onOpenChange={setActivityOpen} />
    </>
  );
}
