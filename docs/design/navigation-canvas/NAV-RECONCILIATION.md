# The Navigation page — all 71 boards, reconciled

Read 2 December 2026 against `nav-canvas-delivery` (PR #274, phases 1–10).
Every board's tree was extracted from the board file itself
(`navigation-boards-extracted.json` in this folder — the machine-readable
audit). 54 boards draw a sidebar; the other 17 are spec, ledger and table
boards with no tree of their own. Both dark twins of every tree read the same
content — verified, nothing dark-only.

## The boards, and what each asks the code

### Spec boards (no tree) — read, reconciled into the plan

| Board | Says | Code status |
| --- | --- | --- |
| `Model` | the composition rules the registry, compose and gate implement | ✅ implemented (`lib/nav/compose.ts`, `gate.ts`) |
| `Registry` | every row: address, "lives today" address, feature key, right | ✅ registry; ⚠ a few rows' feature keys differ from the template keys — phase 12 |
| `Matrix` | who sees what at Gumbo Stores, role by role | 🔶 partially — phase 12 audits each row |
| `Inspiration` | notes only | n/a |
| `Problems` | context switches found and fixed | ✅ the context behaviour `compose.ts` implements |
| `LG-registry` / `LG-rest` / `LG-management` | the ledgers (they are on the Ledger page, mirrored here) | ✅ aliases + registry + management tree |

### Tree boards (per context and role) — the recipes, reconciled

| Board | Person | Tree the board draws | Code status |
| --- | --- | --- | --- |
| `SB-owner` | Retail owner | Home, My work 5 · **Retail 2** (Sales, Shifts and cash-ups, Lay-bys, **Customers**, Products, Fiscal exceptions) · Stock and buying · Finance · People · Reports · Pinned ×3 · Settings | 🔴 composed: no top group, no Finance, no People; Customers sits in its own group; Products drawn under Stock. **Phase 11/12** |
| `SB-owner-kept` | same, arranged | Retail folded, More 2, pins | 🔴 same roots; arrangement itself ✅ (phase 9) |
| `SB-arrange` | arrange state | same tree, drag/hide | ✅ phase 9 |
| `SB-manager` | Shop manager | Home, My work 4 · Retail (Sales…Fiscal exceptions) · Stock and buying · People · Reports · Pinned (Refunds to check) · Settings | 🔴 same roots as SB-owner; also no pinned Pages row |
| `SB-cashier` | Cashier | Home, My work 1 · Retail (Sales, Shifts and cash-ups, Customers) · Settings | 🔴 composed draws Lay-bys too, no top group |
| `SB-accountant` | Outside accountant | Home, My work 3 · **Finance expanded** (Overview, Sales invoices, Spending, Bank and cash, Tax, Reports) · Reports · Settings — **no People, no Stock** | 🔴 composed: no books group at all, People and Stock drawn |
| `SB-starter` | Starter, Tender only | Home, My work 2 · Retail (6 rows) · Stock and buying · Finance · Reports · Settings | 🔴 same roots |
| `SB-mine` | Mine + shop owner | ctx "The mine" · Home, My work 4 · **Mine 2** (Production, Gold chain, Settlements, Exceptions) · Stock and buying · Finance · People · Reports · Pinned · Settings | 🔴 close! composed draws the gold group and shared rows; the ctx selector and the industry-context row under the switcher are the phase 3/4 work — verify rendering |
| `SB-bursar` | School bursar | Home, My work 2 · School (Students, Fees, Boarding, Families) · Finance · Reports · Pinned · Settings | 🔴 composed draws Students, School day, Fees, Families, Boarding — order and set differ; no top group |
| `SB-crm-sales` | CRM sales lead | Home, My work 6 · **Sales 4** (Overview, Pipeline, Leads, Customers, Activities, Performance) · Reports · Pinned ×2 · Settings | 🔴 close — composed has the rows; no top group; the head count semantics are unresolved (see below) |
| `SB-crm-fitter` | Fitting firm (trade's words) | Home, My work 3 · **Work** (Jobs, Documents) · Stock and buying · Settings | ✅ this is extension behaviour (`nav.labels` + narrow rights) — the fixture extension pins it |
| `Main` / `RecordPanelShut` / `Peek` / `Jump` | Retail pages with the record panel and cross-tree highlight | same tree as SB-owner; Jump shows Finance expanded with its six views | 🔴 same roots; ✅ the record panel and highlight behaviour exist |
| `CRM-Deal` / `CRM-Pipeline` | CRM pages with panel | same tree as SB-crm-sales | 🔴 same roots |
| `Rail` / `Phone` | collapsed + phone | same trees, rail/phone rendering | ✅ phase 9 (tree content = SB-owner's roots) |
| `Management` / `Mgmt-Users` / `Mgmt-Phone` | the Management tree | ten groups; 61 rows; role-narrowed | 🔴 tree data ✅ (phase 5) but the rendered Management pages still draw the old settings rail — **completion-plan phase 14** |
| `MG-owner` / `MG-manager` / `MG-mine` / `MG-school` / `MG-crm` / `MG-starter` / `MG-accountant` | the Management tree per role | role-narrowed 61-row trees | 🔴 data ✅ (phase 5); surface ❌ (phase 14); two findings: `MG-crm`'s Finance group draws **only Money and tax** (the money rows are feature-gated in the boards, role-only in `canViewPreferenceItem` — gap), `MG-starter` has no Accountant export etc. |
| `TR-mgmt` | the full Management tree incl. Sales group | the complete 61-row reference | ✅ the tree data matches `TR-mgmt` exactly |

### The model the 71 boards specify together

1. **Nine slots** (TR-slots): switcher · industry context (2+ industries) ·
   Home, My work (count) · the primary industry in its own words · Sales when
   owned · the shared groups **Stock and buying, Finance, People, Reports**,
   each once · Pinned · Plans and apps · foot (sync, Management, Help,
   collapse). The SB boards draw Management as the tree's last row labelled
   **Settings** — TR-slots puts it in the foot. Reconciled reading: the row is
   the Management entry; the foot keeps sync/help/collapse. **Open with the
   author** (TR-slots vs SB-*).
2. **Customers live in Sales, or in the industry where Sales is not owned**
   (slot 6). ✅ fixed in `compose.ts` this round (`moveCustomersToIndustry`) —
   SB-owner's Retail group draws Customers; a CRM tree keeps it in Sales.
3. **Products and Stock are Retail's rows; everywhere else one Inventory and
   one Buying row** (§14). The registry keys Products and Stock to the shared
   group — for a Retail tree they must ride the Retail group. **Gap** (same
   ride-in shape as Customers) — phase 12.
4. **Extra modules ride in every context, once, like Finance — never
   selector options** (CX-rules): the two-industry boards draw "Workshop" as a
   collapsed row next to the shared groups. Compose filters non-context
   verticals out entirely. **Gap** — phase 12.
5. **The industry group head carries a count** (SB-owner Retail 2, SB-crm-sales
   Sales 4, SB-mine Mine 2 — narrow roles: none). The semantics are not stated
   on the boards. **Open question for the author.**
6. **The industry context row under the switcher** ("The mine", `button.ctx`)
   names the current industry when the selector shows. ✅ phase 3/4 — verify
   the render.
7. **Role narrowing** draws the shared groups only to people whose features
   open them (SB-accountant: Finance + Reports, no People, no Stock), and the
   industry's rows only to the roles the module grants (SB-cashier: three
   rows). The composed tree narrows correctly **once the gate is registry-truth**
   — today it is old-model truth. **Phase 11.**
8. **The five destinations with no page** — `/management`, `/records/customers`,
   `/retail/fiscal`, `/gold/settlement`, `/books/reports` — their rows resolve
   through `live:` into old handlers. **Phases 13–14.**

## Where this leaves the delivery

The ten shipped phases built the system; the boards audit shows the rendered
tree still measures against the old model, and five destinations are
addresses without pages. `navigation-completion-plan.md` (phases 11–19) is
the plan to close exactly this. The boards test
(`lib/nav/tests/boards.test.ts`) is the executable reconciliation — it is
committed **skipped** with the audit it ran: turning it on is phase 12's done
when, after the gate migration (11).

## Phase 13 — the five destinations, as delivered

The five addresses serve their own pages (release test 8 now checks every
registry row's own address against the app's routes — no row falls through a
`live:` alternate):

- **`/gold/settlement`** serves the pipeline (the Settlements view); the old
  `/gold/settlement/receipts` and `/gold/receipt` stay as its aliases. The
  views are the boards' four — Settlements, Payouts, Reconciliation, Prices —
  and the registry carries them. **The Approvals view is retired**: it was
  never a board view; the alias map routes `/gold/settlement/approvals` to the
  destination and the approvals flow stays inside the pipeline.
- **`/gold/reconciliation`** is the destination's Reconciliation view — a
  thin surface pointing at where the matching lives today (the pipeline and
  the corrections in Exceptions). The old redirect stub is gone, and the
  alias entry that sent the address to Exceptions is retired with it.
  **Open for the author:** the view's own surface, when drawn, replaces the
  pointer.
- **`/records/customers`** draws the retail context's list; the CRM context
  lands on `/crm/companies`, as the resolver did. Contacts
  (`/records/contacts`) and Statements (`/records/statements`) are the other
  views; each serves its view by serving where its content is
  (`/crm/people`, `/books/customers`).
- **`/retail/fiscal`** draws the board's two views as states (`?state=`);
  their panels are thin — the records live with the tills' end of day, which
  no standalone source holds yet. **Open for the author:** the fiscal
  exceptions' own list, when the fiscal-device work lands it.
- **`/books/reports`** draws its six views as tabs; each is its own page, so
  the root is the destination's map.
- **`/management`** serves the gear's address with the role-narrowed section
  spine (`composeManagement` on the settings rail's own gates) — the surface
  the SE boards draw is phase 14's.

Where a destination's views are also the module's own tab strip (Gold's
`GoldShell`), the strip's words are the module's (Sales, Pricing,
Settlements) and the boards' are the registry's — reconciling those words is
the phase-18 audit's.
## Phase 14 — the Settings home, as delivered

`/management` renders the SE-home surface — **Needs you** from the sources
that hold it (invites not accepted from the members' own Invited state;
Finance setup from Books' set-up steps, drawn only for a workspace that runs
Books; plan renewal from the subscription's period end — the fiscal device
certificate returns with the fiscal-device work, which holds no expiry
today), **Sections** (the workspace's own groups — the tree's groups,
role-narrowed by the same gates the tree asks, plus Plans and apps for the
billing administrator, in the boards' own order), and **Recent changes**
(the activity log, for the workspace's administrators).

Notes for the author:
- The section rail's order is the boards' (Access before Workspace); the
  tree's own order holds for the tree.
- The board's "Find a setting / Ctrl K" affordance is the app bar's — it
  rides with the phase-18 audit.
- The old `SettingsFrame` rail retires route by route (phase 15), not in
  one cut (§3 Sequencing).
- The two `components/settings-frame/model.test.ts` failures are
  pre-existing on the base commit — the old surface's own model tests.

## Phase 15 — the Settings surface, as delivered

The save bar lives in the app bar now (SE-detail, SE-bar), in the boards'
states: nothing changed draws Discard and Save with Ctrl S beside it; two
changes draw Discard (Esc) and "Save 2 changes" (Ctrl S); a refused save
draws "Not saved, no connection · Discard · Try again · Ctrl S"; a saved
page draws the mono stamp "Saved 09:14" for a minute, then the page's clean
line returns. Ctrl S saves and Esc discards wherever the focus is. The foot
keeps only the clean line — who last changed the page, or who may.

- Breadcrumbs (SE-detail): "Settings / <group> / <page>" — the Management
  group the page lives in, derived from the management tree's own groups.
- History: the Activity button takes the board's word — History.
- View only (SE-locked): the state is on the save tools; the downgrade
  retention surface wires it in phase 17, when the subscription's read-only
  state reaches the client.
- The section registers (SE-section — Shop's rows with their current
  values) are the surface's next consumers: each row's value is its own
  source's, so they arrive with the sections' own data work.
- The two `components/settings-frame/model.test.ts` failures stay
  pre-existing (the old surface's model tests, on the base commit too).

## Phase 16 — Roles and rights, and the phone, as delivered

- **`/management/roles`** — the tree row the Mgmt-Map board names (People
  and access: Users, Roles and rights, Job grades), drawing what each right
  does per role: the shop's roles read the roles board's own rows, each
  right naming its key and the tree rows it lights, from the same grants the
  gate asks; the workspace's other roles compose the tree and name the
  registry's feature key for each drawn row. The published Management
  numbers move to 62 rows across the ten groups (the row the board adds).
- **The phone** (Mgmt-Phone, SE-phone): the phone bar draws the same tree
  the sidebar does (phase 9's), and the save tools' states are the boards'
  own (phase 15) — verified by the sidebar and settings suites.

## Phase 17 — started, as delivered

**SE-locked is wired**: the save tools answer the subscription's own state
from the session (`isSubscriptionReadOnly` — release test 7's contract) — a
period-ended subscription draws "View only" in the bar and the keybinds
stand down, on every settings page, with no per-page work. The two states'
pages against the seeded fixtures (ST-buy's onboarding banner, ST-down's
explainer landing) are the next cut.

## Phase 17 — the two states' pages, the spec for the next cut

The boards' own words, from the state boards:

- **ST-buy**: the purchase composes the new rows in place (release test 6,
  pure), then the shell draws the onboarding banner — **"Sales and CRM is
  on · Choose who can use it · Import leads"** — the first action the Users
  page (roles), the second the CRM's import. The banner rides a dismissed-once
  flag keyed to the purchase, beside the onboarding provider's.
- **ST-down**: the row leaves at period end (entitlements gate the features),
  and the ended module's addresses answer an explainer instead of a refusal —
  **"Sales and CRM ended on 15 December / Your 34 deals, 112 leads and 9
  jobs are kept. Adding and editing is off. · Add Sales and CRM · Export
  deals"** — the first action Plans and apps, the second the module's
  export. The kept-counts read the module's own records at read time.

**ST-down is wired**: the gate's refusal carries the address with it
(`/access-blocked?from=…`), and the gate page answers with the boards'
explainer when the address's own module answers — the module's words from
the feature catalog, the records kept, adding and editing off, the two
actions (Plans and apps › Discover; the workspace's own trail). The
generic refusal card keeps every other denial. The kept-counts ("Your 34
deals, 112 leads and 9 jobs") read the module's records at read time —
they land with the explainer's next cut, with the counts per module.
Release tests 6 and 7 then assert the pages, not only the model.

## Phase 17 — what ST-buy still waits on

The banner's words and actions are the boards' own: **"Sales and CRM is on ·
Choose who can use it · Import leads"** — the first the Users page (roles),
the second the CRM's import. It draws when a purchase completes; the
Plans surface's own checkout signals it (a dismissed-once flag keyed to the
purchase, beside the onboarding provider's machinery). The checkout itself —
the model's purchase step rendered as a page — is the piece the states
phase and the Plans surface share, and it is the next cut's first move.

## The audit the review asked for — what it found and fixed

The delivered phases were audited board-per-board against the running app;
four contracts had not reached the boards:

**One address, one row.** The sidebar drew routes under a second section:
a view's canonical href was never offered to the gates (`visibleAddresses`
walked `live` alone), so every row fell back to the legacy address another
row owned; a parent whose own page was not bought borrowed a view's
(`Sales` opening the customer list — that list twice, in two groups); and
no rule kept one address to one row. Fixed: canonical-first resolution,
the parent drops when its own page does not open, repeated addresses fold
into the first row, and Inventory replaces the Stock and Products rows it
covers (TR-destinations). The ungated thin destinations now gate on what
they serve: `/records/*`, `/inventory` and `/buying` open only when a
redirect target opens, `/retail/fiscal` rides the matrix's `retail.fiscal`
grant (a cashier never sees the fiscal device's record), and the portal
refusal runs before the always rows. Four destinations had no page
(`/records/suppliers`, `/crm/reps/me`, `/schools/students/conduct`,
`/schools/students/alumni`); they serve their views and the alias map
points the old addresses at them.

**The app bar's page icon is 16px.** `Icon` carried its size only in
`.ic`, whose rule lives inside the kit's `.ck` scope — outside it (a
page-provided mark, a settings header) the glyph stretched to its grid.
The size is on the element now, and the bar wraps a page-provided mark in
its own 16px cell (AB-Foundations; AB-Principles 06).

**Management rides its own frame.** `/management` (the Settings home) and
`/management/roles` rendered as bare pages while every other page in the
surface rode `ManagementShell`. Both wrap it now: the paint scope, the
content column and Esc-to-leave are the surface's.

**Plans is a real checkout (WK-checkout).** The board draws a purchase —
"Sales and CRM, 15 of 30 days / US$7.50 / Tax, 15.5% / US$1.16 / Due now /
US$8.66 … Pay US$8.66 / Pay by cash or cheque" — and the page drew only
figures. The purchase exists now: `POST /api/preferences/billing/purchase`
records the payment settled by hand, puts the vertical on the bill,
switches its template's features on (never off — a shop that adds the CRM
keeps its till) and recomputes the price. The billing route answers
`lastPurchase` with it.

**The states, closed out.** ST-buy: the shell greets a purchase with the
board's banner — "{Vertical} is on · Choose who can use it · Import leads" —
keyed to the payment, dismissed once. ST-down: the gate page resolves the
address's module through the route table (it read the path as a key and
never fired), and its explainer reads the module's kept records at read
time — "Your 34 deals, 112 leads and 9 jobs are kept" — from
`GET /api/nav/kept-counts`.

## Phase 19 — started: the read model, the API, the hub

The guided setup's foundation is in (`lib/setup/tracks.ts`): the seven
tracks verbatim (Shop 6·18, Payroll 5·20, School 4, Gold 4, Workshop 4,
Sales 4, Stock and finance 4), every step carrying its done-read and its
blocked-read — rule 05 (done is read from the data) and rule 07 (a blocked
step names who can unblock it) as Prisma counts against the workspace's
own records: a paired till, an approved run and a paid batch, a receipt
allocated to an issued invoice, a deal past New, a pour with two
different witnesses. `readSetup`/`readTrack` answer the frame's state —
steps, done, next ("Next: Tax and NSSA numbers"), minutes. Paired test
against a real Postgres.

`GET /api/setup` serves it (org admins alone); `POST` records Start's
picks ("What you run") onto the workspace's verticals, mapped from the
board's track names to the platform's. `/setup` renders the hub
(SU-Home's cards — "Finish setting up the shop · 4 of 7", Next, the first
trade) on the Management frame; the account menu carries "Setup · 3 left"
(SU-Resume).

**What is left of the setup boards:** the frame itself (the 56px bar with
Save and exit, the 280px steps aside, the 720px column, the 64px foot —
phone folded), the per-step screens (each step's form, SU-Retail-1..5,
SU-Payroll-1..3, SU-Phone), the Start wizard's steps 2–3 (The business,
Your plan), resume (`?step=` deep links) and the blocked-step actions
("Ask Rudo Moyo", "Invite a manager"). The SU-Gaps list stands as the
board wrote it.

## The Settings section audit — SN boards, as delivered

**The gate could not open a Management row.** `canOpenFor`'s answer was the
registry's addresses alone; every `address()`-gated management row (Shop's
10, Finance's Books 5, People and pay's 3, CRM's settings 12, Compliance's 4)
is no registry address, so no role ever saw them — the SN boards' trees were
dead rows. `canOpenFor` now falls back to the address checks themselves, but
only for Management's own paths (`isManagementRowPath`): the sidebar's
product pages stay answered by the registry alone, so an industry selector's
probes and a redirect target never widen, and a portal role reaches none
(release test 9 holds).

**The SN role-narrowing**: the address-backed rows are the workspace's
admins' (SN-cashier: Your account alone). The remaining deltas between the
code and the SN boards are the settings rail's own entries — a manager's
Access (the rail grants `users`), a cashier's Job grades and Operations —
which predate this delivery; open for the author, with the SN board each
came from.

**Overview and Plans and apps** (SN-owner-retail) are not Management rows:
Overview is the Management entry itself (the foot's gear), and Plans and
apps is the foot's own destination (TR-destinations) — Billing and
Marketplace "move to Plans and apps" (Mgmt-Map), which is where they live.
Mgmt-Map's 64 destinations in 12 groups vs the code's 62 in 10 is the same
author question: the code folds Apps into Workspace (Integrations, Alerts
and Vane) and Money+Books into Finance; the board splits them.
