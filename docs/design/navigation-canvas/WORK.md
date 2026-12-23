# Corelith navigation — work map

Boards grouped by the build phases in `BM-map.dc.html` (Build map).
Each phase ships on its own behind one flag; the previous sidebar keeps
working until phase 4 turns on. Addresses, aliases and pins are preserved.

## Phase 1 — Canonical addresses

**Done when:** Add /work, /plans, /inventory and /buying as canonical addresses over existing handlers; every old address becomes an alias. Nothing removed.

**Boards (1):**
- `KB-delivery.dc.html`

## Phase 2 — Registry v3

**Done when:** Rewrite lib/nav/registry.ts to the destinations on The tree page. Views replace kids. Test: every ledger row has a home.

**Boards (13):**
- `Inspiration.dc.html`
- `LG-management.dc.html`
- `LG-registry.dc.html`
- `LG-rest.dc.html`
- `Matrix.dc.html`
- `Model.dc.html`
- `PL-brief.dc.html`
- `PL-law.dc.html`
- `PL-sections.dc.html`
- `Problems.dc.html`
- `Registry.dc.html`
- `TR-destinations.dc.html`
- `TR-slots.dc.html`

## Phase 3 — Primary industry and contexts

**Done when:** Store primary industry as product identity. Derive eligible industries from entitlements. compose.ts takes a context. Zero unowned industries, no empty groups.

**Boards (48):**
- `CX-menu-dark.dc.html`
- `CX-menu.dc.html`
- `CX-mine-dark.dc.html`
- `CX-mine.dc.html`
- `CX-overview-dark.dc.html`
- `CX-overview.dc.html`
- `CX-rules.dc.html`
- `CX-shop-dark.dc.html`
- `CX-shop.dc.html`
- `SU-CRM-dark.dc.html`
- `SU-CRM.dc.html`
- `SU-Gaps.dc.html`
- `SU-General-dark.dc.html`
- `SU-General.dc.html`
- `SU-Gold-dark.dc.html`
- `SU-Gold.dc.html`
- `SU-Home-dark.dc.html`
- `SU-Home.dc.html`
- `SU-Map.dc.html`
- `SU-Payroll-1-dark.dc.html`
- `SU-Payroll-1.dc.html`
- `SU-Payroll-2-dark.dc.html`
- `SU-Payroll-2.dc.html`
- `SU-Payroll-3-dark.dc.html`
- `SU-Payroll-3.dc.html`
- `SU-Phone-dark.dc.html`
- `SU-Phone.dc.html`
- `SU-Principles.dc.html`
- `SU-Resume-dark.dc.html`
- `SU-Resume.dc.html`
- `SU-Retail-1-dark.dc.html`
- `SU-Retail-1.dc.html`
- `SU-Retail-2-dark.dc.html`
- `SU-Retail-2.dc.html`
- `SU-Retail-3-dark.dc.html`
- `SU-Retail-3.dc.html`
- `SU-Retail-4-dark.dc.html`
- `SU-Retail-4.dc.html`
- `SU-Retail-5-dark.dc.html`
- `SU-Retail-5.dc.html`
- `SU-Schools-dark.dc.html`
- `SU-Schools.dc.html`
- `SU-Start-dark.dc.html`
- `SU-Start.dc.html`
- `SU-Workshop-dark.dc.html`
- `SU-Workshop.dc.html`
- `Switcher-dark.dc.html`
- `Switcher.dc.html`

## Phase 4 — Sidebar parts

**Done when:** Switcher without selector by default. Context selector for 2+ industries. Six-view cap on a row. Plans and apps row. Explore and Build buttons on Reports.

**Boards (72):**
- `Jump-dark.dc.html`
- `Jump.dc.html`
- `Main-dark.dc.html`
- `Main.dc.html`
- `Parts-dark.dc.html`
- `Parts.dc.html`
- `Peek-dark.dc.html`
- `Peek.dc.html`
- `RC-business-dark.dc.html`
- `RC-business.dc.html`
- `RC-gold-dark.dc.html`
- `RC-gold.dc.html`
- `RC-milling-dark.dc.html`
- `RC-milling.dc.html`
- `RC-payroll-dark.dc.html`
- `RC-payroll.dc.html`
- `RC-retail-dark.dc.html`
- `RC-retail.dc.html`
- `RC-sales-dark.dc.html`
- `RC-sales.dc.html`
- `RC-schools-dark.dc.html`
- `RC-schools.dc.html`
- `RC-workshop-dark.dc.html`
- `RC-workshop.dc.html`
- `RS-business-16.dc.html`
- `RS-business-17.dc.html`
- `RS-business-18.dc.html`
- `RS-business-19.dc.html`
- `RS-mill-12.dc.html`
- `RS-mill-13.dc.html`
- `RS-mill-14.dc.html`
- `RS-mill-15.dc.html`
- `RS-mine-10.dc.html`
- `RS-mine-11.dc.html`
- `RS-mine-8.dc.html`
- `RS-mine-9.dc.html`
- `RS-multi-0.dc.html`
- `RS-multi-1.dc.html`
- `RS-multi-2.dc.html`
- `RS-retail-0.dc.html`
- `RS-retail-1.dc.html`
- `RS-retail-2.dc.html`
- `RS-retail-3.dc.html`
- `RS-sales-20.dc.html`
- `RS-sales-21.dc.html`
- `RS-sales-22.dc.html`
- `RS-school-4.dc.html`
- `RS-school-5.dc.html`
- `RS-school-6.dc.html`
- `RS-school-7.dc.html`
- `RecordPanelShut-dark.dc.html`
- `RecordPanelShut.dc.html`
- `SB-accountant-dark.dc.html`
- `SB-accountant.dc.html`
- `SB-bursar-dark.dc.html`
- `SB-bursar.dc.html`
- `SB-cashier-dark.dc.html`
- `SB-cashier.dc.html`
- `SB-crm-fitter-dark.dc.html`
- `SB-crm-fitter.dc.html`
- `SB-crm-sales-dark.dc.html`
- `SB-crm-sales.dc.html`
- `SB-manager-dark.dc.html`
- `SB-manager.dc.html`
- `SB-mine-dark.dc.html`
- `SB-mine.dc.html`
- `SB-owner-dark.dc.html`
- `SB-owner-kept-dark.dc.html`
- `SB-owner-kept.dc.html`
- `SB-owner.dc.html`
- `SB-starter-dark.dc.html`
- `SB-starter.dc.html`

## Phase 5 — Management

**Done when:** Dissolve Apps. Rename Books to Finance and CRM to Sales. Merge Alert routing with Vane and Reports with Explore. 65 rows become 61.

**Boards (42):**
- `MG-accountant-dark.dc.html`
- `MG-accountant.dc.html`
- `MG-crm-dark.dc.html`
- `MG-crm.dc.html`
- `MG-manager-dark.dc.html`
- `MG-manager.dc.html`
- `MG-mine-dark.dc.html`
- `MG-mine.dc.html`
- `MG-owner-dark.dc.html`
- `MG-owner.dc.html`
- `MG-school-dark.dc.html`
- `MG-school.dc.html`
- `MG-starter-dark.dc.html`
- `MG-starter.dc.html`
- `Management-dark.dc.html`
- `Management.dc.html`
- `Mgmt-Map.dc.html`
- `Mgmt-Phone-dark.dc.html`
- `Mgmt-Phone.dc.html`
- `Mgmt-Users-dark.dc.html`
- `Mgmt-Users.dc.html`
- `SE-bar.dc.html`
- `SE-detail-dark.dc.html`
- `SE-detail.dc.html`
- `SE-dirty-dark.dc.html`
- `SE-dirty.dc.html`
- `SE-home-dark.dc.html`
- `SE-home.dc.html`
- `SE-locked.dc.html`
- `SE-phone.dc.html`
- `SE-section-dark.dc.html`
- `SE-section.dc.html`
- `SN-accountant.dc.html`
- `SN-cashier.dc.html`
- `SN-manager.dc.html`
- `SN-owner-business.dc.html`
- `SN-owner-mill.dc.html`
- `SN-owner-mine.dc.html`
- `SN-owner-retail.dc.html`
- `SN-owner-school.dc.html`
- `TR-mgmt-dark.dc.html`
- `TR-mgmt.dc.html`

## Phase 6 — Plans and apps

**Done when:** One route with Overview, Discover, Invoices and orders. Billing and Marketplace move in. billing_admin permission. Quote, payment and activation tests.

**Boards (6):**
- `WK-checkout-dark.dc.html`
- `WK-checkout.dc.html`
- `WK-discover-dark.dc.html`
- `WK-discover.dc.html`
- `WK-plans-dark.dc.html`
- `WK-plans.dc.html`

## Phase 7 — My work

**Done when:** One list for tasks, approvals, daily reports and Vane's exceptions. Counts feed the sidebar badge. Five tasks, five users per role.

**Boards (2):**
- `WK-mywork-dark.dc.html`
- `WK-mywork.dc.html`

## Phase 8 — Vane as a layer

**Done when:** Remove nav row. App-bar button opens morning brief. Money, permissions and external commitments need approval. Idempotent retries.

**Boards (16):**
- `AB-Foundations.dc.html`
- `AB-Open-dark.dc.html`
- `AB-Open.dc.html`
- `AB-Page-dark.dc.html`
- `AB-Page.dc.html`
- `AB-Principles.dc.html`
- `AB-Record-dark.dc.html`
- `AB-Record.dc.html`
- `AB-Responsive-dark.dc.html`
- `AB-Responsive.dc.html`
- `AB-Tools-dark.dc.html`
- `AB-Tools.dc.html`
- `AppBar-dark.dc.html`
- `AppBar.dc.html`
- `WK-vane-dark.dc.html`
- `WK-vane.dc.html`

## Phase 9 — Rail, phone, arrange

**Done when:** Same tree on rail flyout and phone sheet. Pins and phone shortcuts survive. Boards in Recipes and States.

**Boards (31):**
- `Phone-dark.dc.html`
- `Phone.dc.html`
- `Rail-dark.dc.html`
- `Rail.dc.html`
- `SB-arrange-dark.dc.html`
- `SB-arrange.dc.html`
- `ST-buy-dark.dc.html`
- `ST-buy.dc.html`
- `ST-down-dark.dc.html`
- `ST-down.dc.html`
- `ST-phone-dark.dc.html`
- `ST-phone-more-dark.dc.html`
- `ST-phone-more.dc.html`
- `ST-phone.dc.html`
- `ST-rail-dark.dc.html`
- `ST-rail.dc.html`
- `SY-Limits.dc.html`
- `SY-Pages-dark.dc.html`
- `SY-Pages.dc.html`
- `SY-Panel-dark.dc.html`
- `SY-Panel.dc.html`
- `SY-Phone-dark.dc.html`
- `SY-Phone.dc.html`
- `SY-Principles.dc.html`
- `SY-Queue-dark.dc.html`
- `SY-Queue.dc.html`
- `SY-Service.dc.html`
- `SY-States-dark.dc.html`
- `SY-States.dc.html`
- `SY-Till-dark.dc.html`
- `SY-Till.dc.html`

## Phase 10 — Release tests

**Done when:** The nine tests on the plan page, per template and persona. All green before the flag is on.

**Boards (6):**
- `BM-map.dc.html`
- `CRM-Deal-dark.dc.html`
- `CRM-Deal.dc.html`
- `CRM-Pipeline-dark.dc.html`
- `CRM-Pipeline.dc.html`
- `PL-tests.dc.html`
