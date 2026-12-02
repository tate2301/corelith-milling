# Navigation completion plan — the rest of the canvas

Audience: the agent(s) that finish the navigation redesign and the surfaces it
touches, and the person who decides their order. Written 2 December 2026,
after phases 1–10 shipped (`docs/build-plan/navigation-delivery-plan.md`,
PR #274) and after every board of the canvas was read and reconciled.

## 0. What was audited, and how

The canvas (`docs/design/navigation-canvas/`, served by `pnpm docs:serve` →
`http://127.0.0.1:4321/design/navigation-canvas/`) has fourteen pages and
**238 boards**. Every board's content was extracted from the board files —
54 sidebar trees to
`project/navigation-boards-extracted.json` (the machine-readable audit of the
Navigation page), and every page's text to `project/all-boards-text.json` —
and read against the code.

The Navigation page (`#nav`, 71 boards) is reconciled in full in
**`docs/design/navigation-canvas/NAV-RECONCILIATION.md`**: per-board status,
the model the boards specify together, two open questions for the author,
one rule fixed in code already (Customers ride the industry group where Sales
is not owned — `compose.ts`), and the executable reconciliation
(`lib/nav/tests/boards.test.ts`, committed skipped — it turns on at phase 12).

Everything else on the canvas is audited in §1 below and built by phases
11–19.

## 1. The other thirteen pages, audited

| Canvas page | Boards | What it specifies | Code status | Build? |
| --- | --- | --- | --- | --- |
| `tree` | `TR-slots`, `TR-destinations` | nine slots; 52 destinations with views, gates, addresses | ✅ registry + compose + aliases; 🔴 five destinations have no page (phase 13); 🔴 gate is old-model truth (phase 11) | fix |
| `ledger` | `LG-registry`, `LG-rest`, `LG-management` | every old row → its new home | ✅ aliases, registry, management tree | done |
| `plan` | `PL-brief/law/sections/tests` | the strategy, fifteen rules, nine tests | ✅ tests shipped; scope statement kept | done |
| `recipes` | `RC-*` ×8 contexts (light+dark) | what each context's tree draws | 🔴 composed tree ≠ recipes (phase 12) | fix |
| `roles` | `RS-*` ×24 roles | the tree per role | 🔴 same roots (phase 12) | fix |
| `context` | `CX-*` | selector rules, one/many industries, company overview | ✅ phase 3/4; rules pinned by release tests | done |
| `work` | `WK-mywork/plans/discover/checkout/vane` | the three new destinations | ✅ built (phases 6–8) | done |
| `states` | `ST-rail/phone/phone-more/buy/down` | rail, phone, purchase, downgrade | ✅ rail/phone; 🔴 ST-buy/ST-down are states the app does not draw (phase 17) | fix |
| `mgmt` | `SE-*` (settings surface), `SN-*` (settings nav per role), `Mgmt-Map`, `Mgmt-Users`, `Mgmt-Phone`, `TR-mgmt` | **the Management/settings surface** — home with Needs you, sections, detail pages with save/discard/locked, the Settings bar, per-role nav, roles & rights | 🔴 **not built**: every management page still draws the old settings rail; `/management` has no page; the role map is not a page | build — phases 14–16 |
| `appbar` | `AB-*`, `AppBar` | the bar's contract: 56px, tools never move, one primary (menu behind), quiet signals (number only on Vane), disabled-says-why, record steps, responsive fold, emergency left of tools, sync in the sidebar footer | 🔶 the bar exists (`page-header.tsx`, `app-bar-tools.tsx`); the contract details need a board-per-board audit | audit — phase 18 |
| `sync` | `SY-*` | eight rules; the service's five layers and module declarations; the six states; device sync panel; waiting actions with a five-word life; limits (24/72h till window, 60s retry, 8s stale page, sign-in never kept); till strip and guards | 🔶 largely built — `lib/offline/*` (runtime, outbox, workflow-catalog, entity adapters, service worker), `offline-status-*` with the six states, the till replay | audit — phase 18 |
| `setup` | `SU-*` (37 boards) | **guided setup, redesigned** — seven tracks (Shop 6 steps, Payroll 5, School 4, Gold 4, Workshop 4, Sales 6?, General 4) ending at the first trade; the frame; resume; blocked steps that name who can unblock; the test sale; and `SU-Gaps`, the code prerequisites | 🔴 the app's onboarding dialog is the old shape — the SU boards are a new feature: per-vertical setup read model, employee identity writes, statutory correction, second-approver flow, school provisioning, publish windows, gold chart seed, workshop invoice action | **build** — new phases (below) |
| `build` | `BM-map`, `KB-delivery` | the ten phases | ✅ this PR | done |
| `nav` | 71 boards | the sidebar system | ✅ system built; 🔴 recipes not reconciled (phases 11–12) | fix |

### `SU-Gaps` — the code prerequisites the setup boards name

These are the gaps the setup tracks cannot run without, from the board of
the same name:

1. **A setup read model per vertical** — what is "done" is computed from the
   records, not a flag (`SU-Principles` rule 5: *done is read from the data*).
2. **Onboarding dialog** — replace it with this setup; it never shows for a
   provisioned workspace and offers a weekly cycle the API refuses.
3. **Employee identity** — no write path for tax number, NSSA number, date of
   birth or bank details; accept them on create/update.
4. **Statutory tables** — seeded read-only; a manager must be able to correct
   a rate.
5. **Payroll disbursements** — the page calls routes that do not exist.
6. **Paying out** — one person cannot pay alone; the step says *Needs a
   second person*.
7. **School provisioning** — year/term/classes are seeded by script; the
   setup calls it when the template is a school.
8. **Report cards** — no publish window is seeded; a Home line publishes
   results.
9. **Gold books** — the chart and posting rules are the retail ones.
10. **Workshop** — no invoice from a job card, parts do not move stock,
    equipment kinds are the mine's.
11. **Open periods** — Finance opens this month and next only.

## 2. The phases

Each phase ships behind its own commit with tests, per the working agreement:
paired tests, `pnpm typecheck`, `npx eslint <changed files>` zero new errors,
boards updated in both light and dark. Order matters; the reason is in each.

### Phase 11 — The gate moves into the registry

The tree stops being the old model wearing the new registry. The audit that
proves it: a retail tenant's composed tree has **no top group, no Finance, no
People** — because `visibleAddresses` reads `getWorkspaceSidebarModel`, whose
retail recipe omits the shared foundation that every board draws.

- `lib/nav/gate.ts`: `visibleAddresses`/`canOpenFor` ask the v3 registry and
  the route/feature/role checks (`resolveFeatureKeyForPath`,
  `canAccessRouteWithToken`, `isRouteAllowedForRole`, retail grants, campus
  grants) of each address — including its `live:` alternates — instead of the
  old model's section hrefs.
- The old model keeps only what no registry question answers: the workspace
  switcher options, the home target, quick actions. Its `sections` stop
  being read by the gate.
- Files: `lib/nav/gate.ts`, `lib/workspaces.ts`, `lib/navigation.ts`,
  `components/layout/shell-nav.tsx`.
- Done when: every release test still passes; the four pre-existing
  Books-panel pins are updated or retired deliberately; the composed tree
  per context is registry-truth.
- Boards: none (code). Reference: `Registry.dc.html`, `Model.dc.html`.

**Why first:** every later phase audits against the composed tree.

### Phase 12 — Recipes, reconciled (turn the boards suite on)

Eight contexts, light and dark, plus the 24 role boards: the composed tree
per context and role matches the boards.

- Turn on `lib/nav/tests/boards.test.ts` (committed skipped in phase 10) and
  fix what the audit names. Known gaps, from reading the boards against the
  current compose:
  - **Products and Stock are Retail's rows** (§14: "Retail keeps Products,
    Stock and Buying as three rows; everywhere else one Inventory and one
    Buying") — the registry keys both to the shared group; they must ride
    the Retail group, the same ride-in shape as Customers.
  - **Extra modules ride every context as collapsed rows, never selector
    options** (CX-rules: "Owns Workshop, Payroll or Sales on top of an
    industry — they ride in every context, once, like Finance"): the
    two-industry boards draw "Workshop" as a collapsed row beside the shared
    groups. Compose filters non-context verticals out entirely.
  - Role narrowing: `SB-cashier` (three rows), `SB-bursar` (four school
    rows), `SB-accountant` (Finance + Reports, no People/Stock) — verify the
    gates draw exactly the boards' rows once the gate is registry-truth.
  - The head-count semantics on the industry group (SB-owner Retail 2,
    SB-crm-sales Sales 4, SB-mine Mine 2; narrow roles show none) — **open
    question for the author**; do not build until answered.
- Files: `lib/nav/registry.ts`, `lib/nav/compose.ts`,
  `lib/workspace-products.ts`, `lib/nav/tests/boards.test.ts`.
- Done when: the boards suite is on and green for all eight contexts and the
  roles the boards name; release tests 1–2 keep passing.
- Boards: `RC-*`, `SB-*`, `RS-*`, `PL-law`.

### Phase 13 — The five missing destinations

Pages, each with its board's views:

- `/records/customers` — Customers, Contacts, Statements (one customer
  record with contacts and history; separate entity types stay — `PL-law`).
- `/gold/settlement` — Settlements, Payouts, Reconciliation, Prices.
- `/retail/fiscal` — Open, Resolved.
- `/books/reports` — Statements, Ledger, Month end.
- `/management` — the Settings home (built in phase 14; the route lands here
  so the gear stops falling through to master data).
- Files: `app/records/customers/`, `app/gold/settlement/`,
  `app/retail/fiscal/`, `app/books/reports/`, `app/management/`.
- Done when: each address serves its own page (no `live:` fall-through on
  the sidebar row), views as tabs; release test 8's route check covers them.
- Boards: `TR-destinations` rows, `SE-home`.

### Phase 14 — The Settings home (`/management`)

The surface the SE boards draw, replacing the two-navigation conflict:

- `SE-home`: the Overview page — **Needs you** (the actionable list: fiscal
  device certificate ends 9 Dec → Renew; 2 invites not accepted → Resend;
  Finance setup 4 of 6 → Continue; plan renewal → Review), **Sections** (the
  eight section groups with their rows), **Recent changes** (who did what,
  when).
- The old `SettingsFrame` rail stops drawing on Management routes; the tree
  beside the page is the navigation. One navigation per screen.
- The section groups on the surface are the ones the boards name —
  Overview, Access, Workspace, Finance, Shop, People and pay, Plans and
  apps, Your account — role-narrowed by the `SN-*` boards (the accountant:
  Overview, Finance, Your account; the cashier: Your account only).
- Files: `app/management/page.tsx`, new `components/settings/*`,
  `lib/settings/management-nav.ts` (retired or reduced to what the tree
  needs), `components/layout/app-sidebar.tsx`.
- Done when: `/management` renders the board's home; no second rail on any
  management route; the 61-row tree still lights the page's own row.
- Boards: `SE-home`, `SE-home-dark`, `TR-mgmt`, `Mgmt-Map`, `SN-*`.

### Phase 15 — Sections, details, and the dirty state

- Section pages (`SE-section`): Shop's rows — Tills and devices (2 tills),
  Till rules (Discounts to 10%), Receipts (WhatsApp, printed), Fiscal device
  (Connected), Payments (Cash, EcoCash, Swipe), Posting to Finance (Daily,
  18:00), Staff and PINs (6 staff), Loyalty (Off), Bin (3 items) — each row
  opens its detail, with the row's current value on it.
- Detail pages (`SE-detail`): the setting's fields with the app bar's
  Save/Discard (Ctrl S) and **History** (who set what, when).
- The dirty states (`SE-bar`, `SE-dirty`): two changes → "Save 2 changes",
  Esc discards, saving → spinner, saved → "Saved 09:14", not saved → "Not
  saved, no connection · Try again".
- View only (`SE-locked`): the downgrade retention surface — "View only" in
  the bar.
- Files: the detail pages already exist for most rows (Till rules, Fiscal
  device…); this phase is the **surface** — breadcrumbs (`Settings / Shop /
  Till rules`), the save bar with its states, history, view-only — not new
  settings.
- Done when: a detail page matches `SE-detail`/`SE-bar` in every state; the
  existing pages mount inside the surface unchanged.
- Boards: `SE-section`, `SE-detail`, `SE-dirty`, `SE-locked`, `SE-bar`,
  `SE-phone`.

### Phase 16 — Roles and rights, and the phone

- `Mgmt-Users`: the Users page — the directory, and the role map ("Cashier →
  The floor: Sell at a till `retail.sell` · See sales `retail.sales.view` ·
  Give a refund `retail.refunds.view` …"): what each right draws on the
  tree, per role.
- `Mgmt-Phone` / `SE-phone`: Management and a detail page on a 390px phone.
- Done when: the role-map page renders from the same rights the gate asks;
  the phone boards render.
- Boards: `Mgmt-Users`, `Mgmt-Phone`, `SE-phone`.

### Phase 17 — Purchase and downgrade, in the app

The states, not the model:

- `ST-buy`: buying a module — the Sales rows appear in place, nothing else
  moves (compose is pure; badge invalidation refreshes without a reload),
  then "Sales and CRM is on · Choose who can use it · Import leads".
- `ST-down`: the row leaves at period end; the address explains — "Sales and
  CRM ended on 15 December. Your 34 deals, 112 leads and 9 jobs are kept.
  Adding and editing is off. · Add Sales and CRM · Export deals". Reads
  stay; writes gate (`isSubscriptionReadOnly`, pinned by release test 7);
  the settings surface goes view-only (`SE-locked`).
- Done when: both states render in the app against the seeded fixtures;
  release tests 6 and 7 assert the pages, not only the model.
- Boards: `ST-buy`, `ST-down`, both dark twins; `SE-locked`.

### Phase 18 — App bar, sync: audit and close the gaps

Already shipped as parts. This phase audits each contract board-per-board
and fixes only what breaks it:

- `AB-Principles`: tools never move (Vane, search, notifications right
  edge, same order every page and width); one primary (menu behind it);
  quiet signals (a number only on Vane); a disabled primary stays and says
  why on hover; the bar belongs to the page (it cannot change height, tools
  or order); sync lives in the sidebar footer, not the bar.
- `AB-Page` / `AB-Record` / `AB-Open` / `AB-Responsive` / `AB-Tools`: the
  picker; several ways to create behind one primary; primary-on-hover (8%
  darker, no movement); no-primary pages; record back/prev/next, the
  position fraction, primary-is-a-verb, unsaved → Save, saving → spinner;
  the primary menu with the destructive last; the notifications panel;
  Ctrl K jump-and-create; title-gives-way-first under 1100; controls never
  shrink; emergency left of tools; members stack (three avatars, +6); the
  sync state in the footer.
- `SY-*`: the six states ranked and drawn in the sidebar foot; the device
  sync panel (app / pages / saved data / waiting actions / last sync /
  Install app / Sync now / Clear queue); the queue's five-word life
  (Waiting, Sending, Will be tried again, Needs review with Retry/Remove,
  Waiting on {item}); the limits (60s retry, 8s stale page, 24/72h till
  window measured from the server's last word, sign-in pages never kept);
  the till strip and its guards (unpair refused while work waits; past the
  window, selling stops and says why).
- Done when: a page-per-board checklist passes; anything the audit finds
  becomes its own small phase rather than a rider on this one.
- Boards: `AB-*`, `AppBar`, `SY-*`.

### Phase 19 — Guided setup, the seven tracks

The biggest build left, and the only one the SU boards name as new code:
`SU-Gaps` is its DoR.

- The frame (`SU-Principles`): desktop — 56px bar (workspace left, Save and
  exit right), a 280px aside of every step with its time, a 720px column,
  a 64px foot (Saved left; Back, Skip for now, primary right); phone — 52px
  back + "Step 2 of 6" + close, full-width primary.
- Seven tracks, each ending at its first trade (`SU-Map`):
  **Shop** — Shop type, Your shop, Products and prices (starter catalogue
  162 products / import / one-by-one), Tills and payments, Staff and PINs,
  A test sale → done when a product has a price, a till is paired and a
  cashier has a PIN; blocked until then.
  **Payroll** — Employees, Pay, Cycle and tax, First pay run, Pay and
  payslips → done when a run is approved and a batch is paid; blocked by no
  approved pay, statutory tables not on file, no second approver.
  **School** — School, Classes and fees, Students and parents, First
  receipt → blocked by no active term, no fee structure, no posting rule.
  **Gold** — Site and store, Witnesses, Gold price, First pour → blocked by
  no gold price, fewer than two witnesses.
  **Workshop** — Site and store, Equipment, Technicians, First job card →
  blocked by no site/store, no equipment.
  **Sales** — the first deal moved. **General** — site and store, first
  item, business and tax, first invoice.
- The rules: setup ends at the first trade; everything saves as you go;
  done is read from the data; a blocked step names who can unblock; the
  test sale never reaches the books or the fiscal device; skip is always
  there and leaving is never lost.
- The eleven `SU-Gaps` prerequisites land with the tracks that need them.
- Files: `app/setup/` or under the onboarding surface, the setup read model
  per vertical, `components/onboarding/*` replaced, `lib/onboarding/*` or
  similar.
- Done when: each track renders its boards (light and dark), a seeded
  workspace can run the shop track to the test sale, and the `SU-Gaps`
  list is closed.
- Boards: all 37 `SU-*` boards.

### Phase 20 — Release tests, completed

The nine tests gain what the surfaces added:

- recipes snapshots (phase 12) as release-test material
- route-exists covers the five new pages (phase 13)
- the settings surface renders for every role the `SN-*` boards name
- the ST-down page asserts retention and gated writes end to end
- the setup tracks' blocked-step and first-trade tests
- Files: `lib/nav/tests/*`, plus the surface suites.
- Done when: `pnpm typecheck`, lint zero, the full release suite green —
  the DoD the board's ninth row names.

## 3. Sequencing and risk

**Gate first (11), recipes second (12).** Every audit and every page after
them measures the composed tree; until the tree is registry-truth, audits
measure the bridge.

**The recipes are the acceptance criteria.** The eight contexts are the
product's own words for itself; the suite generated from the boards is what
"the sidebar follows the design spec" means in code.

**Management is the biggest surface (14–16).** It replaces a working
settings UI; the 61-row tree (phase 5) already lights its rows. The old rail
retires route by route, not in one cut.

**Guided setup is its own feature (19).** The 37 SU boards and the eleven
code prerequisites make it a build of its own; it runs after the surfaces it
links from are real.

**What stays out** (`PL-brief`): page contents beyond their navigation, the
paired POS shell, the parent/student/teacher portals, price decisions. The
portals' isolation stays pinned by release test 9.

## 4. Definition of Done, per phase

- `pnpm typecheck` passes
- `npx eslint <changed files>` zero new errors
- Paired tests pass (the recipe suite where the phase has a board)
- Boards updated in light and dark when the design moves
- The release tests stay green after every phase
- `gold-reviewer` review before merge

## 5. Board

The delivery kanban (`KB-delivery`) holds phases 1–10, all done. When this
plan is approved, phase 11 opens as its own swimlane — one card per phase
row here, chunked as the work clarifies, with the same DoR/DoD discipline.