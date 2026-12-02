# Navigation completion plan — the rest of the canvas

Audience: the agent(s) that finish the navigation redesign, and the person who
decides their order. Written 2 December 2026, after phases 1–10 shipped
(`docs/build-plan/navigation-delivery-plan.md`, PR #274).

## 0. The Navigation page, reconciled

All **71 boards of the Navigation page** (`#nav`) have been read — 54 draw
sidebars, extracted to `navigation-boards-extracted.json` in the project
folder; the other 17 are spec/ledger boards. The reconciliation is
`docs/design/navigation-canvas/NAV-RECONCILIATION.md`: what each board asks,
code status per board, the model they specify together, and the open
questions for the author (the industry-head count; Settings row vs foot).
The executable reconciliation is `lib/nav/tests/boards.test.ts` — committed
skipped, turned on by phase 12 below. One finding was fixed already:
Customers now ride the industry group where Sales is not owned
(`compose.ts`), exactly as slot 6 says.

## 1. Where we are

Phases 1–10 delivered the navigation **system**:

- canonical addresses + alias resolution (phase 1)
- registry v3 — 52 destinations, 106 views, `?tab=`/`?view=` hrefs (phase 2)
- primary-industry identity, context selection (phase 3)
- sidebar parts — switcher, selector, six-view cap, Slot 8 (phase 4)
- Management's tree at 61 rows across 10 groups (phase 5)
- `/plans` — four tabs behind `billing_admin`; Billing and Marketplace dissolved (phase 6)
- `/work` — five tabs, needs-a-person badge via `GET /api/nav/badges` (phase 7)
- Vane as a layer — no nav row; decisions on the hash-chained audit trail;
  high-stakes proposals queue in `/work` Approvals (phase 8)
- pins and arrangement migrate across the v3 rewrite (phase 9)
- the nine release tests (phase 10) — which caught two stale aliases

What the preview shows, and why it is not yet the canvas:

**The tree is gated through the old IA.** `canOpenFor` (the gate every sidebar
row passes) derives "what this person may open" from
`getWorkspaceSidebarModel` — the **old** model in `lib/workspaces.ts` +
`lib/navigation.ts`. The new tree renders only the intersection of new
registry × old model. `lib/nav/gate.ts` says so itself: *"This is the bridge
until the checks move out of `getWorkspaceSidebarModel` (BUILD.md, phase 10)"* —
and phase 10 shipped as release tests, not the gate migration. The bridge is
still standing. That is why the sidebar reads like the old navigation wearing
new labels.

**Management has two navigations and neither is the design.** The sidebar
swap to the 61-row tree works — but every `/management/*` and
`/preferences/*` page *also* draws `SettingsFrame`'s own rail
(`lib/settings/management-nav.ts`: People / Operations / School / Compliance
/ Company / My account). The boards (SE-*, TR-mgmt) show one surface: the
tree, and pages under it — home (Overview), sections, detail pages with
save/discard/locked states.

**Five canonical destinations have no page.** The registry rows resolve via
`live:` into old handlers, so the address exists but the destination does not:

| Destination | Board | Today |
| --- | --- | --- |
| `/management` | SE-home | no page — the gear falls through to `/management/master-data` |
| `/records/customers` | TR-destinations | falls through to CRM/retail customer pages |
| `/gold/settlement` | TR-destinations | falls into `/gold/settlement/receipts` |
| `/retail/fiscal` | TR-destinations | no page |
| `/books/reports` | TR-destinations | falls into Books' old reports pages |

**The purchase and downgrade states are pinned in tests, not built in UI.**
ST-down shows the real design: *"Sales and CRM ended on 15 December. Your 34
deals, 112 leads and 9 jobs are kept. Adding and editing is off."* — a
destination page that says what is kept and why writes are off. Release test
7 pins `isSubscriptionReadOnly`; the page does not exist.

## 2. Source of truth

The canvas (`docs/design/navigation-canvas/`, served by `pnpm docs:serve` →
`http://127.0.0.1:4321/design/navigation-canvas/`) has fourteen pages. Each
board is inspectable DOM — the recipes and trees extract from it, which is
how the audit below was made.

| Canvas page | Boards | What it decides |
| --- | --- | --- |
| Plan | `PL-brief`, `PL-law`, `PL-sections`, `PL-tests` | the strategy, the fifteen rules, the nine tests |
| Ledger | `LG-registry`, `LG-rest`, `LG-management` | every old row → its new home |
| Tree | `TR-slots`, `TR-destinations`, `TR-mgmt` | nine slots, 52 destinations, Management after |
| Recipes | `RC-*` (8 contexts), `SB-*` (22 trees), `RS-*` (24 roles) | what each context and role actually sees |
| Context | `CX-*` | one industry, several, the selector |
| Work | `WK-mywork`, `WK-plans`, `WK-discover`, `WK-checkout`, `WK-vane` | the three new destinations |
| States | `ST-rail`, `ST-phone*`, `ST-buy`, `ST-down` | rail, phone, purchase, downgrade |
| Settings | `SE-*`, `Mgmt-*`, `Management` | the Management surface redesign |
| App bar | `AB-*`, `AppBar` | the bar's contract |
| Sync | `SY-*` | offline's six states |
| Setup | `SU-*` | guided setup's seven tracks |
| Build map | `BM-map`, `KB-delivery` | the phases |

`PL-brief` sets the scope: **in** — tree, eight recipes, context selector,
My work, Plans and apps, Vane as a layer, rail, phone, purchase and
downgrade, the Management tree. **Out** — the contents of each page, the
paired POS shell, the parent/student/teacher portals, price decisions.

## 3. The plan — phases 11–19

Each phase ships behind its own commit with tests, per the working agreement:
paired tests, `pnpm typecheck`, `npx eslint <changed files>` zero new errors,
boards updated in both light and dark. Order matters; the reason is in each
phase.

### Phase 11 — The gate moves into the registry

The tree stops being the old model wearing the new registry, and becomes the
registry gated directly.

- `lib/nav/gate.ts`: `visibleAddresses`/`canOpenFor` ask the v3 registry and
  the route/feature/role checks (`resolveFeatureKeyForPath`,
  `canAccessRouteWithToken`, `isRouteAllowedForRole`, retail grants, campus
  grants) of each address — the same checks the old model made of its own
  hrefs, asked of the registry's addresses and `live:` alternates instead.
- The old model (`getWorkspaceSidebarModel`) keeps only what no registry
  question answers: the workspace switcher options, the home target, quick
  actions. Its `sections` stop being read by the gate.
- Files: `lib/nav/gate.ts`, `lib/workspaces.ts`, `lib/navigation.ts`,
  `components/layout/shell-nav.tsx`.
- Done when: every release test still passes; the four pre-existing
  `navigation.test.ts` / `workspace-feature-resolution.test.ts` Books-panel
  pins are updated or retired deliberately (they pin the old model); the
  composed tree per context is registry-truth.
- Boards: none (code). Reference: `Registry.dc.html`, `Model.dc.html`.

**Why first:** every later phase audits against the composed tree. Until the
tree is truth-driven, recipe audits measure the bridge.

### Phase 12 — Recipes, reconciled

Eight contexts, light and dark, plus the role boards: the composed tree per
context and role matches the boards.

- Extract each board's tree (they are DOM; the audit script that read them
  for this plan does it) into fixtures: `RC-business`, `RC-sales`,
  `RC-retail`, `RC-schools`, `RC-gold`, `RC-workshop`, `RC-payroll`
  (Milling is out — "Milling is not in this repository", PL-brief) and the
  `SB-*` role trees.
- A test composes per fixture (role × features × profile) and asserts the
  groups, rows and view sets against the board fixture.
- Fix what the audit finds — expected findings, from reading the boards
  against the current compose: trade words per context (`RC-business`'s
  "Work | Projects | Jobs | Customers | Documents"; the shop's
  Products/Stock as two rows per §14, one Inventory row elsewhere per §01),
  role-narrowed trees (`SB-cashier`: Sales, Shifts, Customers only), pins
  and Pinned pages per board.
- Files: `lib/nav/registry.ts`, `lib/nav/compose.ts`,
  `lib/workspace-products.ts`, `lib/workspaces.ts`, new
  `lib/nav/tests/recipes.test.ts` (+ fixtures).
- Done when: the recipe suite passes for all eight contexts and the roles
  the boards name; zero unowned industries, no empty groups (release tests 1
  and 2 keep passing).
- Boards: `RC-*`, `SB-*`, `RS-*`, `PL-law`.

### Phase 13 — The five missing destinations

Pages, each with its board's views:

- `/records/customers` — Customers, Contacts, Statements (one customer
  record per `PL-law`: "One customer record with contacts and history.
  Separate entity types stay.")
- `/gold/settlement` — Settlements, Payouts, Reconciliation, Prices
- `/retail/fiscal` — Open, Resolved
- `/books/reports` — Statements, Ledger, Month end
- `/management` — the Settings home (built in phase 14; the route lands here
  so the gear stops falling through to master data)
- Files: `app/records/customers/`, `app/gold/settlement/`,
  `app/retail/fiscal/`, `app/books/reports/`, `app/management/`.
- Done when: each address serves its own page (no `live:` fall-through on
  the sidebar row), each with its views as tabs; release test 8's
  route-exists check covers them.
- Boards: `TR-destinations` rows, `SE-home` for `/management`.

### Phase 14 — The Settings home (`/management`)

The surface the SE boards draw, replacing the two-navigation conflict.

- `SE-home`: the Overview page — Needs you (the actionable setup list:
  fiscal device certificate, invites not accepted, Finance setup 4 of 6,
  plan renewal), Sections (the eight section groups with their rows),
  Recent changes.
- The old `SettingsFrame` rail stops drawing on Management routes: the tree
  beside the page is the navigation. One navigation per screen.
- Files: `app/management/page.tsx`, new `components/settings/*`,
  `lib/settings/management-nav.ts` (retired or reduced to what the tree
  needs), `components/layout/app-sidebar.tsx`.
- Done when: `/management` renders the board's home; no second rail on any
  management route; the 61-row tree still lights the page's own row.
- Boards: `SE-home`, `SE-home-dark`, `TR-mgmt`, `Mgmt-Map`.

### Phase 15 — Sections, details, and the dirty state

- Section pages (`SE-section`): Shop's rows — Tills and devices, Till rules,
  Receipts, Fiscal device, Payments, Posting to Finance, Staff and PINs,
  Loyalty, Bin — each row opens its detail.
- Detail pages (`SE-detail`): the setting's fields with the app bar's
  Save/Discard (Ctrl S), History (who changed what, when).
- The dirty states (`SE-bar`, `SE-dirty`): two changes → "Save 2 changes",
  saving → spinner, saved → "Saved 09:14", not saved → "Not saved, no
  connection · Try again".
- View only (`SE-locked`): the downgrade retention page, "View only" in the
  bar.
- Files: the detail pages already exist for most rows (Till rules, Fiscal
  device…); this phase is the **surface** — breadcrumbs (`Settings / Shop /
  Till rules`), the save bar, history, view-only — not new settings.
- Done when: a detail page matches `SE-detail`/`SE-bar` in every state;
  the existing pages mount inside the surface unchanged.
- Boards: `SE-section`, `SE-detail`, `SE-dirty`, `SE-locked`, `SE-bar`.

### Phase 16 — Roles and rights, and the phone

- `Mgmt-Users`: the Users page — the directory, and the role map
  ("Cashier → The floor: Sell at a till `retail.sell`…"): what each right
  draws on the tree.
- `Mgmt-Phone` / `SE-phone`: Management and a detail page on a 390px phone.
- Done when: the role map page renders from the same rights the gate asks;
  the phone boards render.
- Boards: `Mgmt-Users`, `Mgmt-Phone`, `SE-phone`.

### Phase 17 — Purchase and downgrade, in the app

The states, not the model:

- `ST-buy`: buying a module — the Sales rows appear in place, nothing else
  moves (the compose is pure; the badge invalidation refreshes without a
  reload), then "Sales and CRM is on · Choose who can use it · Import leads".
- `ST-down`: the row leaves at period end; the address explains — "Sales and
  CRM ended on 15 December. Your 34 deals, 112 leads and 9 jobs are kept.
  Adding and editing is off. · Add Sales and CRM · Export deals". Reads
  stay; writes gate (`isSubscriptionReadOnly`, already pinned by release
  test 7).
- Done when: both states render in the app against the seeded fixtures;
  release tests 6 and 7 assert the pages, not only the model.
- Boards: `ST-buy`, `ST-down`, both dark twins.

### Phase 18 — App bar, sync, setup: audit and close the gaps

Already shipped as parts (`PL-brief`: "Already shipped: sidebar,
Management, app bar, offline status. This work changes their content, not
their parts."). This phase audits each contract and fixes only what breaks
it:

- `AB-*`: tools never move (Vane, search, notifications right edge, same
  order); one primary; a disabled primary stays and says why; a number only
  on Vane; emergency left of tools.
- `SY-*`: the six offline states, device sync panel, waiting actions, the
  till, phone.
- `SU-*`: the seven guided-setup tracks, resume, phone.
- Done when: a page-per-board checklist passes; anything the audit finds
  becomes its own small phase rather than a rider on this one.
- Boards: `AB-*`, `SY-*`, `SU-*`.

### Phase 19 — Release tests, completed

The nine tests gain what the surface added:

- recipes snapshots (phase 12) run as release test 10 material
- route-exists covers the five new pages (phase 13)
- the settings surface renders for every role the boards name
- the ST-down page asserts retention and gated writes end to end
- Files: `lib/nav/tests/*`.
- Done when: `pnpm typecheck`, lint zero, the full release suite green —
  the DoD the board's ninth row names.

## 4. Sequencing and risk

**Gate first (11), recipes second (12).** Every audit and every page after
them measures the composed tree; until the tree is registry-truth, audits
measure the bridge. This answers the open question from the phase-10
handover: the gate migration is first, not last.

**The recipes are the acceptance criteria.** The eight contexts are the
product's own words for itself; the suite generated from the boards (phase
12) is what "the sidebar follows the design spec" means in code.

**Management is the biggest surface (14–16).** It replaces a working
settings UI; the 61-row tree (phase 5) already lights its rows. The old rail
retires route by route, not in one cut.

**What stays out** (`PL-brief`): page contents beyond their navigation, the
paired POS shell, the parent/student/teacher portals, price decisions. The
portals' isolation stays pinned by release test 9.

## 5. Definition of Done, per phase

- `pnpm typecheck` passes
- `npx eslint <changed files>` zero new errors
- Paired tests pass (the recipe suite where the phase has a board)
- Boards updated in light and dark when the design moves
- The release tests stay green after every phase
- `gold-reviewer` review before merge

## 6. Board

The delivery kanban (`KB-delivery`) holds phases 1–10, all done. When this
plan is approved, phase 11 opens as its own swimlane — one card per phase
row here, chunked as the work clarifies, with the same DoR/DoD discipline.