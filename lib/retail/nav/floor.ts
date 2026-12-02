import { CashRegister, Clock, Package, Receipt, SquaresFour, Stamp, Storefront, Users } from "@/lib/icons";

import type { RetailNavModule } from "./types";

/** The floor: today's trading, the tills and the people buying. */
export const floorNav: RetailNavModule = {
  id: "retail-floor",
  title: "The floor",
  icon: Storefront,
  items: [
    // The workspace root: current on `/retail` itself, never on the pages under it.
    { href: "/retail", icon: SquaresFour, label: "Overview", exact: true, requires: [["retail.reports", "view"]] },
    { href: "/retail/sales", icon: Receipt, label: "Sales", requires: [["retail.sell", "view"]] },
    {
      href: "/retail/shifts",
      icon: CashRegister,
      label: "Shifts",
      // A cashier's are their own: the list's server scopes it.
      requires: [
        ["retail.cash-control", "view"],
        ["retail.sell", "open-shift"],
      ],
    },
    // FLR-06: goods put aside and paid off over time.
    { href: "/retail/laybys", icon: Package, label: "Lay-bys", requires: [["retail.laybys", "view"]] },
    // After Lay-bys: the day closes after its last sale and hand-over.
    { href: "/retail/shifts/end-of-day", icon: Clock, label: "End of day", requires: [["retail.end-of-day", "view"]] },
    // The fiscal device's exceptions (TR-destinations): the matrix's to refuse —
    // a cashier never sees the device's record (the Roles board: Fiscal device R).
    { href: "/retail/fiscal", icon: Stamp, label: "Fiscal exceptions", requires: [["retail.fiscal", "view"]] },
    { href: "/retail/customers", icon: Users, label: "Customers", requires: [["retail.customers", "view"]] },
  ],
};
