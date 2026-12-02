# Corelith navigation — delivery plan

This document is the single source of truth for delivering the Corelith
navigation redesign. It captures the concept, the rules an agent must follow,
and the step-by-step plan. Read it before touching any file in
`docs/design/navigation-canvas/` or the navigation code.

## 1. Concept

The navigation redesign replaces the old sidebar/tree with one computed tree
per workspace, drawn from what the workspace owns and what the person may
open. Nothing is greyed, locked or empty; unowned things live only in
Discover. Eight rules govern every row (TR-slots, section 4 of the canvas):

1. A row is one destination. Its views are local tabs. At most six views
   under a row.
2. A group heading exists only for two rows or more.
3. No row is ever greyed, locked or hinting.
4. A group with no row that passes the gate does not render (heading included).
5. Counts only for things that need a person. Grey by default, red when
   urgent. Never for totals.
6. Words are the trade's (Retail says Products and Stock; a workshop says
   Assets).
7. Tools are linked, not listed (Explore and Build open from Reports and
   records).
8. Order is fixed; arrangement is the person's (fold a group, hide a row into
   More, reorder within a group — nothing else).

The sidebar has nine slots (TR-slots): switcher; industry context (only for
two or more owned industries); Home + My work; primary industry group;
Sales (when owned); shared groups (Stock and buying, Finance, People,
Reports); Pinned; Plans and apps; foot (sync, Management, Help, collapse).

The full destination registry (52 destinations, views, gates, addresses) is
in `TR-destinations.dc.html`. The Management tree (61 rows) is in
`LG-management.dc.html`. The build order is in `BM-map.dc.html` (10 phases).

### Design canvas (reference material)

`docs/design/navigation-canvas/` holds the exported design canvas:
- `project/*.dc.html` — one file per board (dark twins are separate files).
- `project/canvas.json` — board positions, section pages, canvas notes.
- `project/_runtime/`, `project/assets/`, `project/ds/`, `project/*.css` —
  runtime and styles the boards depend on (do not move; boards reference them
  relatively).
- `viewer.js` / `index.html` / `viewer.css` — the canvas viewer.
- `WORK.md` / `work-map.json` / `project/work/phase-N-*/` — boards grouped by
  build phase.
- `scripts/docs-server.mjs` + `pnpm docs:serve` (port 4321) serves `docs/`.

Preview URL: `http://127.0.0.1:4321/design/navigation-canvas/`

## 2. Rules an agent must follow

### Engineering (from AGENTS.md)
- No backward compatibility. Remove obsolete paths; no compatibility layers,
  fallbacks or migrations.
- Simplest implementation that fully meets current requirements. No
  speculative abstractions.
- Grow in layers: smallest working version first, then add capability.
- Modular components, clear separation of concerns.
- Lean on existing dependencies; do not reimplement common functionality.
- Conventional Commits for commit messages.
- No secrets in code; secrets in `.env` only.

### Design system (required reading)
Before any UI change, read `docs/design-system/README.md` and the relevant
files in `docs/design-system/`, plus `docs/ux/platform-ux-playbook.md` and
`docs/design-system/08-cookbook-patterns.md`. Key non-negotiables:
- One page, one thing.
- Tabs on their own row, filters on the row below.
- No summary band on a working page.
- Tables are not wrapped in cards.
- One table per active view; vertical tabs for multi-table contexts.
- Full-bleed primary tables and progressive disclosure.
- `font-mono` for numeric/time values.

### Navigation-specific rules
- Sidebar labels must match the canonical destination names in
  `TR-destinations.dc.html` and the group names in `TR-slots.dc.html`.
  (Primary-industry group labels are "The floor", "School", "The mine",
  "The workshop", "Payroll"; shared groups "Stock and buying", "Finance",
  "People", "Reports"; foot "Plans and apps", "Management", "Help".)
  Note: the previous attempt to rename primary-industry labels was reverted
  by the user; do not re-apply without explicit approval.
- Dark twins (`*-dark.dc.html`) must stay structurally identical to their
  light twin.
- Every board change must be made in both light and dark variants.
- Boards are static `.dc.html` files; they reference `./_runtime/`,
  `./assets/`, `./ds/`, `./theme.css` etc. relatively. Do not move boards
  out of `project/` (breaks rendering) and do not rename them (breaks
  `canvas.json` and `work-map.json`).

### Definition of Ready / Done (from AGENTS.md)
- DoR: relevant test identified, schema deps on `main`, reviewer named.
- DoD: `pnpm typecheck` passes, `npx eslint <changed files>` zero new
  errors, target tests pass, `gold-reviewer` approved.

### Forbidden patterns
- Source change without a paired test (for P0 migrations).
- Schema change without a migration witness test.
- Merging on red CI.
- "I'll add the test in a follow-up".
- Editing files outside your charter without lead approval.

## 3. Delivery plan

Work proceeds in the 10 build phases from `BM-map.dc.html`. Each phase
ships on its own behind one flag; the previous sidebar keeps working until
phase 4 turns on. Guardrails: server enforcement stays authoritative; the
tree only hides, never grants; keep deep links, aliases, pins, phone
shortcuts and the paired POS shell exactly as they are.

### Phase 1 — Canonical addresses
- Add `/work`, `/plans`, `/inventory`, `/buying` as canonical addresses over
  existing handlers. Every old address becomes an alias. Nothing removed.
- Files: `app/*`, `lib/nav/match.ts`.
- Done when: every address in the ledger resolves.
- Boards: none (code only). Reference: `LG-rest.dc.html`.

### Phase 2 — Registry v3
- Rewrite `lib/nav/registry.ts` to the destinations on `TR-destinations`.
  Views replace kids. Sales gains Overview and Activities; Leads and Deals
  stop being siblings of Visits. Explore and Build leave the tree for
  Reports' bar. Delete retired nodes (no compatibility layer).
- Files: `lib/nav/registry.ts`, `nav.test.ts`.
- Done when: test — every ledger row has a home.
- Boards: `Registry`, `Matrix`, `TR-slots`, `TR-destinations`, `Model`,
  `Problems`, `Inspiration`, `LG-registry`, `LG-rest`, `LG-management`,
  `PL-brief`, `PL-law`, `PL-sections`.

### Phase 3 — Primary industry and contexts
- Store primary industry as a product identity. Derive eligible industries
  from entitlements. `compose.ts` takes a context; extensions ride in every
  context; a group of one loses its heading.
- Files: `lib/workspaces.ts`, `lib/workspace-products.ts`,
  `lib/nav/compose.ts`.
- Done when: zero unowned industries; no empty groups.
- Boards: `CX-*`, `Switcher`, `SU-*`.

### Phase 4 — Sidebar parts
- Switcher without selector by default. Context selector for two or more
  industries. Six-view cap on a row. Plans and apps row. Explore and Build
  buttons on Reports.
- Files: `components/layout/sidebar/*`.
- Done when: boards in Recipes and Context render correctly.
- Boards: `SB-*`, `Main`, `RecordPanelShut`, `Rail`, `Peek`, `Jump`,
  `Parts`, `Phone`, `RS-*`, `RC-*`.

### Phase 5 — Management
- Dissolve Apps. Rename Books to Finance and CRM to Sales. Merge Alert
  routing with Vane and Reports with Explore.
- Files: `lib/nav/management.ts`.
- Done when: 65 rows become 61.
- Boards: `MG-*`, `Management`, `Mgmt-*`, `TR-mgmt`, `SE-*`, `SN-*`,
  `Mgmt-Map`.

### Phase 6 — Plans and apps
- One route with Overview, Discover, Invoices and orders. Billing and
  Marketplace move in. A `billing_admin` permission, separate from app
  access.
- Files: `app/plans/*`, `lib/platform/*`.
- Done when: quote, payment and activation tests pass.
- Boards: `WK-plans`, `WK-discover`, `WK-checkout`.

### Phase 7 — My work
- One list for tasks, approvals, daily reports and Vane's exceptions.
  Counts feed the sidebar badge.
- Files: `app/work/*`, nav badges endpoint.
- Done when: five tasks, five users per role.
- Boards: `WK-mywork`.

### Phase 8 — Vane as a layer
- Remove nav row. App-bar button opens morning brief. Money, permissions
  and external commitments need approval. Log actor, version, source,
  decision.
- Files: app-bar, `lib/vane/*`.
- Done when: idempotent retries.
- Boards: `WK-vane`, `AB-*`, `AppBar`.

### Phase 9 — Rail, phone, arrange
- Same tree on rail flyout and phone sheet. Pins and phone shortcuts
  survive the move.
- Files: `components/layout/*`.
- Done when: boards in States render correctly.
- Boards: `Rail`, `Phone`, `SB-arrange`, `ST-*`, `SY-*`.

### Phase 10 — Release tests
- The nine tests on the plan page, per template and persona.
- Files: `lib/nav/*.test.ts`, e2e.
- Done when: all green before the flag is on.
- Boards: `PL-tests`, `BM-map`, `PL-brief`, `PL-law`, `PL-sections`.

## 4. Agent execution instructions

1. **Read first.** Before any change, read this plan, `AGENTS.md`, the
   relevant build-phase boards in `docs/design/navigation-canvas/project/`
   (use `WORK.md` / `work-map.json` to find them), and the design-system
   docs. Open the canvas in the viewer to inspect.
2. **Scope.** Work one phase at a time, in order. Do not skip phases. Each
   phase ships behind one flag and keeps the previous sidebar working until
   phase 4.
3. **Branch/worktree.** Use `isolation: "worktree"` per AGENTS.md workflow.
   Charter hook warns on out-of-zone edits.
4. **Paired tests.** Every source change needs a paired test. For P0
   migrations, no exceptions. Add the test in the same commit.
5. **Migrations.** Schema changes require a migration witness test in the
   same commit.
6. **Verification.** Run `pnpm typecheck` (plain `tsc` is not enough — use
   the script), `npx eslint <changed files>` (zero new errors), and target
   tests. Preview affected screens manually.
7. **Review.** Invoke `gold-reviewer` against the diff before merge.
8. **Commit style.** Conventional Commits. Link the PR to the preview URL
   for `hurudza-creative` tenant.
9. **Do not edit the canvas boards** unless the change is a deliberate
   design update reviewed against the source-of-truth boards. Boards are
   reference material; code is the deliverable.
10. **Do not move boards** out of `project/` — they reference `./_runtime/`,
    `./assets/`, `./ds/` relatively and `canvas.json`/`work-map.json` point at
    them.

## 5. Deliverables checklist

- [x] Phase 1: canonical addresses + aliases.
- [x] Phase 2: registry v3 + tests.
- [x] Phase 3: primary industry identity + compose.
- [x] Phase 4: sidebar parts + six-view cap.
- [x] Phase 5: management tree (61 rows).
- [x] Phase 6: plans and apps route.
- [x] Phase 7: my work.
- [x] Phase 8: Vane as layer.
- [x] Phase 9: rail, phone, arrange.
- [x] Phase 10: release tests green.
- [x] `pnpm typecheck` and `pnpm lint` green.
- [ ] Preview verified on `hurudza-creative` tenant — the preview link is
  on the PR; a person still has to open it and look.
- [x] PR opened with filled template and preview link (#274).

## 6. References

- `AGENTS.md` — engineering principles, workflow, DoR/DoD, forbidden patterns.
- `docs/design-system/README.md`, `docs/ux/platform-ux-playbook.md`,
  `docs/design-system/08-cookbook-patterns.md` — design rules.
- `docs/design/navigation-canvas/` — design canvas, viewer, work map.
- `docs/design/navigation-canvas/project/BM-map.dc.html` — build map.
- `docs/design/navigation-canvas/project/TR-slots.dc.html`,
  `TR-destinations.dc.html` — tree rules and destination registry.
- `docs/design/navigation-canvas/project/PL-law.dc.html` — 15 rules.
- `docs/design/navigation-canvas/project/LG-management.dc.html` — management
  tree (65 → 61).
- `docs/design/navigation-canvas/WORK.md`, `work-map.json` — board-to-phase map.
