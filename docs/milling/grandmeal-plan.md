# Grandmeal pipeline: how the fork meets it

`grandmeal-workflow.md` is the spec. This file says where each rule lives,
what was there before, and the order of work. Every rule is enforced in the
service that changes the record; screens only show what the service allows.

## Decisions

1. **One trip record.** A trip is `MillingDelivery`, which already has truck,
   driver, route, odometer and fuel. It gains a sales rep, a dispatch date,
   spare bags, the driver's readings out and in, security's approvals, and a
   balance. Seller trips (`MillingSellerTrip`) predate the spec: a rep who
   sells along the way now uses a trip's spare bags. Seller trips stay
   readable for history, but no new ones are offered once trips carry
   spares.
2. **A delivery is one order's allocation on one trip**
   (`MillingTripDelivery`). The bags it carries are the existing
   `MillingDeliveryLine` rows, one per lot.
3. **Order status** is the spec's: PENDING, ONGOING, COMPLETE, CLOSED,
   CANCELLED. The old statuses migrate: DRAFT → PENDING, CONFIRMED and
   IN_DELIVERY → ONGOING, DELIVERED → COMPLETE, CLOSED and CANCELLED stay as
   they are.
4. **Quantities** are stored in bags. An order line entered in tonnes is
   converted with the product's net weight (1 t = 1000 / net kg bags) and
   keeps the tonnes it was entered in.
5. **The production run is one entry.** It records product, bags, batch
   number and date produced, and deducts the product's recipe. The bags land
   AVAILABLE in Factory store under the batch: they are not held for QC,
   because the spec says they show at once. The existing batch, stage and
   pack-run screens stay for mills that work that way.
6. **Cost treatment** is a mill side-table keyed by the core product
   (`MillingCostTreatment`). Only the Accounting group may set it. Fuel takes
   its treatment from the machine it is issued to: a vehicle is a
   distribution expense; the mill and the generator are cost of sales.
7. **Roles** are mill groups (`lib/milling/access/groups.ts`), held on top
   of core's role:
   - Owner and Auditor map to core SUPERADMIN, plus the Auditor group.
   - Accountant, Manager, Production, Stores, Marketing agent, Sales rep,
     Driver and Security are groups.
   - Who may void follows core Books' own rules.
8. **Audit:** every service writes `PlatformAuditEvent` (append-only, with
   who, when and old and new values). A device id is added where the request
   carries one.

## Order of work (one PR each)

| # | Scope | Spec |
| --- | --- | --- |
| A | Groups for the spec's roles; orders: Pending → Ongoing → Complete → Closed / Cancelled, marketing agent, assigning a rep, bags or tonnes; the unpaid-balance block; vouchers | Stage 2, Permissions |
| B | Production run with batch number and date, recipe inputs (maize and packaging per bag), the below-zero refusal, yield variance, bag cost; cost treatments | Workspace setup, Stage 1 |
| C | Trips: plan (manager), assign deliveries (accountant), spare bags, loading by batch oldest-first with load = deliveries + spares, driver readings, security out and in, truck stock location | Stage 3 |
| D | Rep terminal: own trip only, deliver, route sale, new customer, voucher, offline queue | Stage 4 |
| E | Return count, trip balance, damaged and missing, shortfall list; accounting's Awaiting close, matching payments, closing, locking | Stages 5 and 6 |
| F | Books postings for every event; fuel by machine; gross sales and discounts as separate lines | What each event posts |
| G | Reports and the audit log page | Audit trail and reports |

## Status

| # | State |
| --- | --- |
| A | Done: groups (Accountant, Marketing agent, Security, Outside accountant; a core MANAGER holds no money rights), the order pipeline with its migration, bags or tonnes, the unpaid-balance block on orders and Sell, vouchers |
| B | Done: one-entry production run (scan or pick, bags, batch number, date produced; the recipe's maize, bag and thread come off oldest first; actual maize kept as yield variance; refused below zero naming the input; bags AVAILABLE under the batch; bag cost from cost-of-sales inputs, shown to accounting only); cost treatments set by accounting only, a run refusing an untreated input; fuel's treatment from its machine |
| C | Done (corelith-milling#18): plan, assign, spares, load by batch oldest first against capacity, driver readings, security out and in, the truck's stock location. Barcode scanning at load is not yet built: stores picks the batch |
| D | Done (corelith-milling#18): the rep's own trip, deliveries with close-short or deliver-later, route sales with the credit block and voucher, new customers with origin, offline queue made once per request id |
| E | Done (corelith-milling#18): count back, the trip balance, damaged and missing bags settled to driver, rep or write-off, Awaiting close, accounting confirms payment, order and trip close |
| F | Done (`lib/milling/books/stock-postings.ts`, `returns.ts`): production run through work in progress at bag cost, operating-expense inputs expensed; cost of sales on every sale (delivery, route, office) at the bag's moving average cost; damaged bags written off; missing bags written off or owed back by staff; fuel issued by Stores on the mill's own sheet, by machine (truck to fuel expense, mill and generator to cost of sales); delivery invoices with the voucher as a line discount; bags given back after a sale credited in Books at the price billed, back on hold for QC or written off, their cost reversed. Each posts once through core's posting engine; a failure waits in Books under Needs posting |
| G | Done: the audit log (`/milling/audit`), and the reports (`lib/milling/reports/grandmeal.ts`): daily summary, stock on hand by batch, place and age, raw material usage, dispatch log (agent, rep, driver, truck, route, batches), trip balance, sales by rep, agent, customer, route and product, vouchers, awaiting close and ageing, profit and loss from Books. Batch trace is `/milling/trace`. Money reports are accounting's only. Loading scans batch numbers or bag barcodes |
| Sales desk | Done: marketing's own board (`/milling/marketing`); the sales desk (`/milling/sales-desk`) where the accountant or a manager assigns a rep and an optional driver; a trip with a driver, a rep or both; bags a buyer did not take are sold to another customer on the trip or sent back to the store; each person's sidebar holds only their rows (needs core's `hidden` nav hook, huchu#271) |

## Configuration, not code

Grandmeal's products (Mealie meal 5, 10, 20 and 50 kg, each with a barcode),
recipes (maize per bag, the bag, thread), stock locations (Factory store,
Factory shop) and categories are tenant data, set at go-live; no client's
names live in the code. The mill buys maize through intake and core's
buying is off in `TEMPLATE_MILLING`, so finished goods are never on a
purchase order. The shop is General retail, so the customer ID check is
off.
