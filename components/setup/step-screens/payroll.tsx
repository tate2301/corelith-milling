"use client";

/**
 * The payroll track's five step screens (SU-Payroll-1, SU-Payroll-2,
 * SU-Payroll-3), plus the Done card and the blocked action (SU-Principles 07).
 *
 * Each screen renders inside `SetupFrame`'s 720px column — a title is the
 * frame's business, so these are the fields and nothing else. Everything saves
 * as you go (rule 02): every save posts to `/api/setup/step/payroll` and
 * refreshes the reads, so nothing is held on the screen. A blocked step names
 * who can unblock it (rule 07): `BlockedAction` is the board's chip, and the
 * Pay screen and the Pay screen-out refuse with the board's own sentences.
 */

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

/* ---------------------------------------------------------------------- *
 * Shared
 * ---------------------------------------------------------------------- */

const INPUT_CLASS =
  "h-9 w-full rounded-[7px] bg-[var(--surface)] px-3 text-sm shadow-[0_0_0_1px_var(--line)]";
const PRIMARY_CLASS =
  "h-9 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)] disabled:bg-[var(--tray)] disabled:text-[var(--faint)]";
const GHOST_CLASS = "h-9 rounded-[7px] px-3 text-sm text-[var(--ink-2)] hover:bg-[var(--tray)]";
const FIGURE_CLASS = "font-mono tabular-nums text-right";

/** "US$ 1,179.50" — the board's own way of writing a figure (mono in the table). */
function fmtMoney(amount: number, currency: string) {
  const symbol = currency.trim().toUpperCase() === "USD" ? "US$" : currency.trim().toUpperCase();
  return `${symbol} ${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** The positions a payroll setup hires (SU-Payroll-1: Cashier, Manager, Cleaner). */
const POSITION_CHOICES: Array<{ id: string; label: string }> = [
  { id: "MANAGER", label: "Manager" },
  { id: "SUPERVISOR", label: "Supervisor" },
  { id: "CASHIER", label: "Cashier" },
  { id: "CLERK", label: "Clerk" },
  { id: "STOREKEEPER", label: "Storekeeper" },
  { id: "SUPPORT_STAFF", label: "Cleaner (support staff)" },
  { id: "ACCOUNTANT", label: "Accountant" },
  { id: "ADMINISTRATOR", label: "Administrator" },
  { id: "BUYER", label: "Buyer" },
  { id: "SALES_REP", label: "Sales rep" },
  { id: "DRIVER", label: "Driver" },
  { id: "TECHNICIAN", label: "Technician" },
  { id: "OPERATOR", label: "Operator" },
];

const POSITION_LABELS = new Map(POSITION_CHOICES.map((choice) => [choice.id, choice.label]));

/** A chip the status columns use: Complete, Photo missing, Loaded, Approved. */
function Chip({ children, tone = "muted" }: { children: React.ReactNode; tone?: "ok" | "warn" | "muted" }) {
  const toneClass =
    tone === "ok"
      ? "text-[var(--ok)] shadow-[inset_0_0_0_1px_var(--ok)]"
      : tone === "warn"
        ? "text-[var(--bad)] shadow-[inset_0_0_0_1px_var(--bad)]"
        : "text-[var(--ink-3)] shadow-[inset_0_0_0_1px_var(--line)]";
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${toneClass}`}>
      {children}
    </span>
  );
}

/** Rule 07's chip: "Needs a manager / Ask Rudo Moyo". */
export function BlockedAction({
  who,
  action,
}: {
  who: string;
  action?: { label: string; href: string } | null;
}) {
  return (
    <div className="space-y-2 rounded-[8px] px-4 py-3 shadow-[0_0_0_1px_var(--line)]">
      <p className="text-sm font-medium">Needs {who}</p>
      {action ? (
        <Link
          href={action.href}
          className="inline-flex h-8 items-center rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)]"
        >
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

/** Everything saves as you go (rule 02): the post, the error line, the refresh. */
function useSaveStep() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fetchJson("/api/setup/step/payroll", { method: "POST", body: JSON.stringify(body) });
      router.refresh();
      return true;
    } catch (failure) {
      setError(getApiErrorMessage(failure, "The step did not save. Try again."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, save };
}

function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="text-sm text-[var(--bad)]">{error}</p>;
}

/* ---------------------------------------------------------------------- *
 * 1 · Employees (SU-Payroll-1): "Who do you pay?"
 * ---------------------------------------------------------------------- */

export function PayrollEmployeesScreen({
  initial,
}: {
  initial: {
    people: Array<{
      id: string;
      name: string;
      position: string;
      siteName: string | null;
      complete: boolean;
    }>;
  };
}) {
  const { busy, error, save } = useSaveStep();
  const [adding, setAdding] = React.useState(false);
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [position, setPosition] = React.useState("SUPPORT_STAFF");
  const [nextOfKinName, setNextOfKinName] = React.useState("");
  const [nextOfKinPhone, setNextOfKinPhone] = React.useState("");
  const [village, setVillage] = React.useState("");
  const [photoUrl, setPhotoUrl] = React.useState("");

  /** "Upload a photo" — read locally, saved as the data URL itself. */
  const onPhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhotoUrl(String(reader.result ?? ""));
    reader.readAsDataURL(file);
  };

  const saveEmployee = async () => {
    // "Name, phone, next of kin, village and photo are all required" — the
    // board's blocked-by, checked here so the button never posts half of one.
    if (!name.trim() || !phone.trim() || !nextOfKinName.trim() || !nextOfKinPhone.trim() || !village.trim() || !photoUrl) {
      return;
    }
    const saved = await save({
      step: "employees",
      name,
      phone,
      position,
      nextOfKinName,
      nextOfKinPhone,
      villageOfOrigin: village,
      photoUrl,
    });
    if (saved) {
      setAdding(false);
      setName("");
      setPhone("");
      setNextOfKinName("");
      setNextOfKinPhone("");
      setVillage("");
      setPhotoUrl("");
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-2)]">Who do you pay?</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--ink-3)]">
            <th className="py-1.5 pr-3 font-medium">Name</th>
            <th className="py-1.5 pr-3 font-medium">Position</th>
            <th className="py-1.5 pr-3 font-medium">Site</th>
            <th className="py-1.5 font-medium" />
          </tr>
        </thead>
        <tbody>
          {initial.people.map((person) => (
            <tr key={person.id} className="border-t border-[var(--line)]">
              <td className="py-2 pr-3">
                <span className="flex items-center gap-2">
                  <span className="font-mono text-xs text-[var(--ink-3)]">
                    {person.name
                      .split(/\s+/)
                      .filter(Boolean)
                      .map((part) => part[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase()}
                  </span>
                  {person.name}
                </span>
              </td>
              <td className="py-2 pr-3">{POSITION_LABELS.get(person.position) ?? person.position}</td>
              <td className="py-2 pr-3 text-[var(--ink-2)]">{person.siteName ?? "—"}</td>
              <td className="py-2 text-right">
                {person.complete ? (
                  <Chip tone="ok">Complete</Chip>
                ) : (
                  <Chip tone="warn">Photo missing</Chip>
                )}
              </td>
            </tr>
          ))}
          {initial.people.length === 0 ? (
            <tr className="border-t border-[var(--line)]">
              <td colSpan={4} className="py-3 text-[var(--ink-3)]">
                Nobody is on the payroll yet.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {!adding ? (
        <button type="button" onClick={() => setAdding(true)} className={GHOST_CLASS}>
          Add employee
        </button>
      ) : (
        <div className="space-y-3 rounded-[8px] p-4 shadow-[0_0_0_1px_var(--line)]">
          <p className="text-sm font-medium">New employee</p>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Full name</span>
            <input className={INPUT_CLASS} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Phone</span>
            <input className={INPUT_CLASS} value={phone} onChange={(event) => setPhone(event.target.value)} />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Position</span>
            <select
              className={INPUT_CLASS}
              value={position}
              onChange={(event) => setPosition(event.target.value)}
            >
              {POSITION_CHOICES.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Next of kin</span>
            <input
              className={INPUT_CLASS}
              value={nextOfKinName}
              onChange={(event) => setNextOfKinName(event.target.value)}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Next of kin phone</span>
            <input
              className={INPUT_CLASS}
              value={nextOfKinPhone}
              onChange={(event) => setNextOfKinPhone(event.target.value)}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Village of origin</span>
            <input className={INPUT_CLASS} value={village} onChange={(event) => setVillage(event.target.value)} />
          </label>
          <div className="flex items-center gap-3">
            <label className="flex-1 space-y-1.5">
              <span className="block text-sm font-medium">Photo</span>
              <input
                type="file"
                accept="image/*"
                onChange={onPhoto}
                className="block w-full text-sm text-[var(--ink-2)] file:mr-3 file:rounded-[7px] file:border-0 file:bg-[var(--tray)] file:px-3 file:py-1.5 file:text-sm file:text-[var(--ink)]"
              />
            </label>
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- a data URL preview, not a remote image
              <img src={photoUrl} alt="" className="size-10 flex-none rounded-full object-cover" />
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setAdding(false)} className={GHOST_CLASS}>
              Cancel
            </button>
            <button
              type="button"
              disabled={
                busy ||
                !name.trim() ||
                !phone.trim() ||
                !nextOfKinName.trim() ||
                !nextOfKinPhone.trim() ||
                !village.trim() ||
                !photoUrl
              }
              onClick={() => void saveEmployee()}
              className={PRIMARY_CLASS}
            >
              Save employee
            </button>
          </div>
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * 2 · Pay (SU-Payroll-1): "What does each person earn?"
 * ---------------------------------------------------------------------- */

type PayExtra = { label: string; amount: number };

export function PayrollPayScreen({
  initial,
}: {
  initial: {
    templates: Array<{
      id: string;
      name: string;
      position: string;
      baseAmount: number;
      currency: string;
    }>;
    people: Array<{
      id: string;
      name: string;
      templateId: string | null;
      approved: boolean;
      baseAmount: number | null;
      currency: string;
      extras: Array<PayExtra>;
    }>;
  };
}) {
  const { busy, error, save } = useSaveStep();
  const [newTemplate, setNewTemplate] = React.useState(false);
  const [templateName, setTemplateName] = React.useState("");
  const [templatePosition, setTemplatePosition] = React.useState("SUPPORT_STAFF");
  const [templateBase, setTemplateBase] = React.useState("");

  /** One person's draft: the template they are on, their base, their extras. */
  const drafts = React.useMemo(() => {
    const map = new Map<
      string,
      { templateId: string | null; baseAmount: string; extras: PayExtra[] }
    >();
    for (const person of initial.people) {
      map.set(person.id, {
        templateId: person.templateId,
        baseAmount: person.baseAmount === null ? "" : String(person.baseAmount),
        extras: person.extras.map((extra) => ({ ...extra })),
      });
    }
    return map;
  }, [initial.people]);

  const [rows, setRows] = React.useState(drafts);
  React.useEffect(() => setRows(drafts), [drafts]);

  const templateById = React.useMemo(
    () => new Map(initial.templates.map((template) => [template.id, template])),
    [initial.templates],
  );

  const setRow = (id: string, patch: Partial<{ templateId: string | null; baseAmount: string; extras: PayExtra[] }>) => {
    setRows((current) => {
      const row = current.get(id);
      if (!row) return current;
      const next = new Map(current);
      next.set(id, { ...row, ...patch });
      return next;
    });
  };

  const saveTemplate = async () => {
    const base = Number(templateBase);
    if (!templateName.trim() || !Number.isFinite(base) || base <= 0) return;
    const saved = await save({
      step: "pay",
      template: { name: templateName, position: templatePosition, baseAmount: base },
    });
    if (saved) {
      setNewTemplate(false);
      setTemplateName("");
      setTemplateBase("");
    }
  };

  const savePerson = async (id: string) => {
    const row = rows.get(id);
    if (!row?.templateId) return;
    const template = templateById.get(row.templateId);
    if (!template) return;
    const base = Number(row.baseAmount);
    if (!Number.isFinite(base) || base <= 0) return;
    await save({
      step: "pay",
      template: {
        name: template.name,
        position: template.position,
        baseAmount: template.baseAmount,
        currency: template.currency,
      },
      assignment: { employeeId: id, baseAmount: base, extras: row.extras },
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-2)]">What does each person earn?</p>

      <div className="space-y-2">
        <p className="text-xs font-medium text-[var(--ink-3)]">Salary templates</p>
        {initial.templates.map((template) => (
          <p key={template.id} className="text-sm">
            {template.name} ·{" "}
            <span className={FIGURE_CLASS}>{fmtMoney(template.baseAmount, template.currency)}</span>
          </p>
        ))}
        {initial.templates.length === 0 ? (
          <p className="text-sm text-[var(--ink-3)]">No template yet — add one below.</p>
        ) : null}
        {!newTemplate ? (
          <button type="button" onClick={() => setNewTemplate(true)} className={GHOST_CLASS}>
            New template
          </button>
        ) : (
          <div className="space-y-3 rounded-[8px] p-4 shadow-[0_0_0_1px_var(--line)]">
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Template name</span>
              <input
                className={INPUT_CLASS}
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Position</span>
              <select
                className={INPUT_CLASS}
                value={templatePosition}
                onChange={(event) => setTemplatePosition(event.target.value)}
              >
                {POSITION_CHOICES.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Base pay</span>
              <input
                className={INPUT_CLASS}
                inputMode="decimal"
                value={templateBase}
                onChange={(event) => setTemplateBase(event.target.value)}
              />
            </label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setNewTemplate(false)} className={GHOST_CLASS}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !templateName.trim() || !(Number(templateBase) > 0)}
                onClick={() => void saveTemplate()}
                className={PRIMARY_CLASS}
              >
                Save template
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-4">
        {initial.people.map((person) => {
          const row = rows.get(person.id);
          if (!row) return null;
          return (
            <div key={person.id} className="space-y-2 border-t border-[var(--line)] pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium">{person.name}</p>
                {person.approved ? <Chip tone="ok">Approved</Chip> : null}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-[var(--ink-3)]">Salary template</span>
                  <select
                    className={INPUT_CLASS}
                    value={row.templateId ?? ""}
                    onChange={(event) => {
                      const template = templateById.get(event.target.value);
                      // Picking a template offers its base as the starting point;
                      // the base stays editable below.
                      setRow(person.id, {
                        templateId: event.target.value || null,
                        baseAmount: template ? String(template.baseAmount) : row.baseAmount,
                      });
                    }}
                  >
                    <option value="">Pick a template…</option>
                    {initial.templates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-[var(--ink-3)]">Base pay</span>
                  <input
                    className={INPUT_CLASS}
                    inputMode="decimal"
                    value={row.baseAmount}
                    onChange={(event) => setRow(person.id, { baseAmount: event.target.value })}
                  />
                </label>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--ink-3)]">Extras</p>
                {row.extras.map((extra, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      className={INPUT_CLASS}
                      value={extra.label}
                      onChange={(event) => {
                        const extras = row.extras.map((candidate, at) =>
                          at === index ? { ...candidate, label: event.target.value } : candidate,
                        );
                        setRow(person.id, { extras });
                      }}
                    />
                    <input
                      className={`${INPUT_CLASS} w-28`}
                      inputMode="decimal"
                      value={String(extra.amount)}
                      onChange={(event) => {
                        const amount = Number(event.target.value);
                        const extras = row.extras.map((candidate, at) =>
                          at === index ? { ...candidate, amount: Number.isFinite(amount) ? amount : 0 } : candidate,
                        );
                        setRow(person.id, { extras });
                      }}
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${extra.label || "extra"}`}
                      onClick={() =>
                        setRow(person.id, {
                          extras: row.extras.filter((_, at) => at !== index),
                        })
                      }
                      className={GHOST_CLASS}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setRow(person.id, { extras: [...row.extras, { label: "", amount: 0 }] })}
                  className={GHOST_CLASS}
                >
                  Add extra
                </button>
              </div>
              <button
                type="button"
                disabled={busy || !row.templateId || !(Number(row.baseAmount) > 0)}
                onClick={() => void savePerson(person.id)}
                className={PRIMARY_CLASS}
              >
                Save pay
              </button>
            </div>
          );
        })}
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * 3 · Cycle and tax (SU-Payroll-2): "Pay cycle and tax"
 * ---------------------------------------------------------------------- */

export function PayrollCycleScreen({
  initial,
}: {
  initial: {
    cycle: "MONTHLY" | "FORTNIGHTLY" | null;
    paidIn: "USD" | "ZWG" | null;
    tables: {
      paye: { label: string; loaded: boolean } | null;
      nssa: { label: string; loaded: boolean } | null;
      levy: { label: string; loaded: boolean } | null;
    };
    people: Array<{ id: string; name: string; taxNumber: string | null; nssaNumber: string | null }>;
  };
}) {
  const { busy, error, save } = useSaveStep();
  const [cycle, setCycle] = React.useState<"MONTHLY" | "FORTNIGHTLY">(initial.cycle ?? "MONTHLY");
  const [paidIn, setPaidIn] = React.useState<"USD" | "ZWG">(initial.paidIn ?? "USD");
  const [numbers, setNumbers] = React.useState(() =>
    Object.fromEntries(
      initial.people.map((person) => [
        person.id,
        { tax: person.taxNumber ?? "", nssa: person.nssaNumber ?? "" },
      ]),
    ) as Record<string, { tax: string; nssa: string }>,
  );

  const segmented = (current: string, value: string, label: string, onPick: () => void) => (
    <button
      type="button"
      aria-pressed={current === value}
      onClick={onPick}
      className={
        current === value
          ? "h-10 flex-1 rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)]"
          : "h-10 flex-1 rounded-[8px] px-4 text-sm shadow-[0_0_0_1px_var(--line)] hover:bg-[var(--hover)]"
      }
    >
      {label}
    </button>
  );

  const saveCycle = async () => {
    await save({
      step: "cycle",
      cycle,
      paidIn,
      numbers: initial.people.map((person) => ({
        employeeId: person.id,
        ...(numbers[person.id]?.tax?.trim() ? { taxNumber: numbers[person.id].tax.trim() } : {}),
        ...(numbers[person.id]?.nssa?.trim() ? { nssaNumber: numbers[person.id].nssa.trim() } : {}),
      })),
    });
  };

  const statutoryRow = (name: string, table: { label: string; loaded: boolean } | null) => (
    <div className="flex items-center justify-between border-t border-[var(--line)] py-2 text-sm">
      <span>{name}</span>
      <span className="flex items-center gap-2 text-[var(--ink-3)]">
        {table ? (
          <>
            <span>{table.label}</span>
            <Chip tone="ok">Loaded</Chip>
          </>
        ) : (
          <Chip tone="warn">Not loaded</Chip>
        )}
      </span>
    </div>
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-2)]">Pay cycle and tax</p>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-[var(--ink-3)]">Paid</p>
        <div className="flex gap-2">
          {segmented(cycle, "MONTHLY", "Monthly", () => setCycle("MONTHLY"))}
          {segmented(cycle, "FORTNIGHTLY", "Fortnightly", () => setCycle("FORTNIGHTLY"))}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-[var(--ink-3)]">Paid in</p>
        <div className="flex gap-2">
          {segmented(paidIn, "USD", "US$", () => setPaidIn("USD"))}
          {segmented(paidIn, "ZWG", "ZWG", () => setPaidIn("ZWG"))}
        </div>
      </div>

      <div className="space-y-0.5">
        {statutoryRow("PAYE bands, US$", initial.tables.paye)}
        {statutoryRow("NSSA", initial.tables.nssa)}
        {statutoryRow("AIDS levy", initial.tables.levy)}
      </div>

      <div className="space-y-3">
        <p className="text-xs font-medium text-[var(--ink-3)]">Employee</p>
        {initial.people.map((person) => (
          <div key={person.id} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr]">
            <p className="flex items-center text-sm">{person.name}</p>
            <label className="block space-y-1.5">
              <span className="block text-xs text-[var(--ink-3)]">Tax number</span>
              <input
                className={INPUT_CLASS}
                value={numbers[person.id]?.tax ?? ""}
                onChange={(event) =>
                  setNumbers((current) => ({
                    ...current,
                    [person.id]: { ...(current[person.id] ?? { nssa: "" }), tax: event.target.value },
                  }))
                }
              />
            </label>
            <label className="block space-y-1.5">
              <span className="block text-xs text-[var(--ink-3)]">NSSA number</span>
              <input
                className={INPUT_CLASS}
                value={numbers[person.id]?.nssa ?? ""}
                onChange={(event) =>
                  setNumbers((current) => ({
                    ...current,
                    [person.id]: { ...(current[person.id] ?? { tax: "" }), nssa: event.target.value },
                  }))
                }
              />
            </label>
          </div>
        ))}
      </div>

      <ErrorLine error={error} />
      <button
        type="button"
        disabled={busy}
        onClick={() => void saveCycle()}
        className={PRIMARY_CLASS}
      >
        Save
      </button>
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * 4 · First pay run (SU-Payroll-2): "Run the first payroll"
 * ---------------------------------------------------------------------- */

export function PayrollRunScreen({
  initial,
}: {
  initial: {
    run: {
      id: string;
      label: string;
      status: string;
      lines: Array<{ employee: string; gross: number; paye: number; nssa: number; net: number }>;
    } | null;
    tablesLoaded: boolean;
    periodOpen: boolean;
  };
}) {
  const { busy, error, save } = useSaveStep();

  const totals = React.useMemo(() => {
    const lines = initial.run?.lines ?? [];
    return {
      gross: lines.reduce((sum, line) => sum + line.gross, 0),
      paye: lines.reduce((sum, line) => sum + line.paye, 0),
      nssa: lines.reduce((sum, line) => sum + line.nssa, 0),
      net: lines.reduce((sum, line) => sum + line.net, 0),
    };
  }, [initial.run]);

  const blocked = !initial.tablesLoaded || !initial.periodOpen;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <p className="text-sm text-[var(--ink-2)]">Run the first payroll</p>
        {initial.run ? (
          <>
            <span className="text-sm font-medium">{initial.run.label}</span>
            <Chip>{initial.run.status.toLowerCase()}</Chip>
          </>
        ) : null}
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--ink-3)]">
            <th className="py-1.5 pr-3 font-medium">Employee</th>
            <th className={FIGURE_CLASS + " py-1.5 pr-3 font-medium"}>Gross</th>
            <th className={FIGURE_CLASS + " py-1.5 pr-3 font-medium"}>PAYE</th>
            <th className={FIGURE_CLASS + " py-1.5 pr-3 font-medium"}>NSSA</th>
            <th className={FIGURE_CLASS + " py-1.5 font-medium"}>Net</th>
          </tr>
        </thead>
        <tbody>
          {(initial.run?.lines ?? []).map((line) => (
            <tr key={line.employee} className="border-t border-[var(--line)]">
              <td className="py-2 pr-3">{line.employee}</td>
              <td className={FIGURE_CLASS + " py-2 pr-3"}>{line.gross.toFixed(2)}</td>
              <td className={FIGURE_CLASS + " py-2 pr-3"}>{line.paye.toFixed(2)}</td>
              <td className={FIGURE_CLASS + " py-2 pr-3"}>{line.nssa.toFixed(2)}</td>
              <td className={FIGURE_CLASS + " py-2"}>{line.net.toFixed(2)}</td>
            </tr>
          ))}
          {initial.run && initial.run.lines.length > 0 ? (
            <tr className="border-t-2 border-[var(--line)]">
              <td className="py-2 pr-3 text-sm font-medium">Total</td>
              <td className={FIGURE_CLASS + " py-2 pr-3 font-medium"}>{totals.gross.toFixed(2)}</td>
              <td className={FIGURE_CLASS + " py-2 pr-3 font-medium"}>{totals.paye.toFixed(2)}</td>
              <td className={FIGURE_CLASS + " py-2 pr-3 font-medium"}>{totals.nssa.toFixed(2)}</td>
              <td className={FIGURE_CLASS + " py-2 font-medium"}>
                US$ {totals.net.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
            </tr>
          ) : null}
          {!initial.run ? (
            <tr className="border-t border-[var(--line)]">
              <td colSpan={5} className="py-3 text-[var(--ink-3)]">
                Nothing has been run yet. Approving runs this month&apos;s payroll.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {!initial.tablesLoaded ? (
        <p className="text-sm text-[var(--bad)]">Statutory tables must be on file</p>
      ) : null}
      {!initial.periodOpen ? (
        <div className="space-y-2">
          <p className="text-sm text-[var(--bad)]">A period must be open</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save({ step: "open-period" })}
            className={GHOST_CLASS}
          >
            Open the period
          </button>
        </div>
      ) : null}

      <ErrorLine error={error} />
      <button
        type="button"
        disabled={busy || blocked}
        onClick={() => void save({ step: "first-run" })}
        className={PRIMARY_CLASS}
      >
        Approve pay run
      </button>
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * 5 · Pay and payslips (SU-Payroll-3): "Pay and give out payslips"
 * ---------------------------------------------------------------------- */

export function PayrollPayOutScreen({
  initial,
}: {
  initial: {
    run: { id: string; label: string; netTotal: number; currency: string } | null;
    people: number;
    /** The run's per-person payslip rows: Payslip / Net / Download. */
    lines: Array<{ name: string; net: number }>;
    approver: { id: string; name: string } | null;
    currentUserId: string | null;
    batchPaid: boolean;
  };
}) {
  const { busy, error, save } = useSaveStep();

  /** The payslip, printed from the page: a small table, then the print dialog. */
  const downloadPayslip = (name: string) => {
    const run = initial.run;
    if (!run) return;
    const win = window.open("", "_blank", "width=420,height=560");
    if (!win) return;
    win.document.write(`<!doctype html><html><head><title>Payslip — ${name}</title>
      <style>body{font:13px system-ui;margin:24px}table{width:100%;border-collapse:collapse}
      td,th{padding:6px 0;border-bottom:1px solid #ddd;text-align:right}
      th:first-child,td:first-child{text-align:left}h1{font-size:15px}</style></head><body>
      <h1>Payslip — ${run.label}</h1>
      <table><tr><th>${name}</th><th></th></tr>
      <tr><td>Net pay</td><td>${run.currency} ${initial.lines.find((line) => line.name === name)?.net.toFixed(2) ?? ""}</td></tr>
      </table></body></html>`);
    win.document.close();
    win.print();
  };

  // SU-Gaps #6: one person cannot pay alone. The run's approver cannot also
  // custody its cash — the step says who can (rule 07), and the API would only
  // refuse with the same sentence.
  const isTheApprover = Boolean(initial.approver && initial.currentUserId === initial.approver.id);

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-2)]">Pay and give out payslips</p>
      {initial.run ? (
        <>
          <p className={`${FIGURE_CLASS} text-lg font-semibold`}>
            {fmtMoney(initial.run.netTotal, initial.run.currency)}
          </p>
          <p className="text-sm text-[var(--ink-2)]">
            {initial.people} {initial.people === 1 ? "person" : "people"} · cash
            {initial.batchPaid ? " · " : null}
            {initial.batchPaid ? <Chip tone="ok">Paid</Chip> : null}
          </p>

          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-[var(--ink-3)]">
                <th className="py-1.5 pr-3 font-medium">Payslip</th>
                <th className={FIGURE_CLASS + " py-1.5 pr-3 font-medium"}>Net</th>
                <th className="py-1.5 font-medium" />
              </tr>
            </thead>
            <tbody>
              {initial.lines.map((line) => (
                <tr key={line.name} className="border-t border-[var(--line)]">
                  <td className="py-2 pr-3">{line.name}</td>
                  <td className={FIGURE_CLASS + " py-2 pr-3"}>{line.net.toFixed(2)}</td>
                  <td className="py-2 text-right">
                    <button type="button" onClick={() => downloadPayslip(line.name)} className={GHOST_CLASS}>
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="text-sm text-[var(--ink-3)]">No approved run to pay yet.</p>
      )}

      <ErrorLine error={error} />
      {isTheApprover ? (
        <BlockedAction
          who="a second person"
          action={{ label: "Invite a manager", href: "/preferences/organization/users" }}
        />
      ) : (
        <button
          type="button"
          disabled={busy || !initial.run || initial.batchPaid}
          onClick={() =>
            void save({ step: "pay-out", runId: initial.run?.id, cashCustodianId: initial.currentUserId })
          }
          className={PRIMARY_CLASS}
        >
          Finish
        </button>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 * Done (SU-Payroll-3): "Payroll is running"
 * ---------------------------------------------------------------------- */

export function PayrollDoneCard({
  summary,
}: {
  summary: {
    employees: number;
    approved: number;
    cycle: string | null;
    numbersMissing: number;
    runLabel: string | null;
    paidTotal: number | null;
    paidMethod: string | null;
    payslipsReady: number;
  };
}) {
  const rows: Array<[string, React.ReactNode]> = [
    ["Employees", `${summary.employees} ${summary.employees === 1 ? "person" : "people"}`],
    ["Pay", `${summary.approved} approved`],
    [
      "Cycle and tax",
      summary.cycle
        ? `${summary.cycle}${summary.numbersMissing > 0 ? ` · ${summary.numbersMissing} ${summary.numbersMissing === 1 ? "number" : "numbers"} missing` : ""}`
        : "Not set",
    ],
    ["First pay run", summary.runLabel ? `${summary.runLabel}, approved` : "Not run"],
    [
      "Paid",
      summary.paidTotal !== null
        ? `US$ ${summary.paidTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${summary.paidMethod ? `, ${summary.paidMethod}` : ""}`
        : "Not paid",
    ],
    ["Payslips", `${summary.payslipsReady} ready`],
  ];

  return (
    <div className="space-y-4">
      <p className="text-sm font-medium">Payroll is running</p>
      <dl className="space-y-0.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between border-t border-[var(--line)] py-2">
            <dt className="text-[var(--ink-2)]">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/payroll/runs"
          className="inline-flex h-9 items-center rounded-[8px] bg-[var(--action-fill)] px-4 text-sm font-medium text-[var(--on-action)]"
        >
          Open payroll
        </Link>
        <Link
          href="/setup/payroll?step=cycle"
          className="inline-flex h-9 items-center rounded-[7px] px-3 text-sm text-[var(--ink-2)] hover:bg-[var(--tray)]"
        >
          Add tax numbers
        </Link>
        <Link
          href="/"
          className="inline-flex h-9 items-center rounded-[7px] px-3 text-sm text-[var(--ink-2)] hover:bg-[var(--tray)]"
        >
          Go to Home
        </Link>
      </div>
    </div>
  );
}