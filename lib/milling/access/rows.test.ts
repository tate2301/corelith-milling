import { describe, expect, it } from "vitest";

import { MILL_ROW_HREFS } from "@/extensions/milling/nav-server";

import { millAccessFor } from "./groups";
import { rowsLeftOut } from "./rows";

/** What a person in these groups sees of the mill's sidebar. */
const sees = (groups: string[], role = "CLERK") => {
  const access = millAccessFor(role, groups);
  const hidden = new Set(rowsLeftOut(access, MILL_ROW_HREFS));
  // Core's own rows (Sites, Approvals) keep core's gates; only the mill's are the mill's to leave out.
  return MILL_ROW_HREFS.filter((href) => href.startsWith("/milling") && !hidden.has(href));
};

describe("each person's sidebar holds only their work", () => {
  it("gives marketing its buyers and orders, and nothing of stock, money or the gate", () => {
    const rows = sees(["MARKETING"]);
    expect(rows).toEqual(expect.arrayContaining(["/milling/marketing", "/milling/orders"]));
    for (const href of ["/milling/sales-desk", "/milling/close-out", "/milling/gate", "/milling/stock", "/milling/production/runs", "/milling/audit", "/milling"]) expect(rows).not.toContain(href);
  });

  it("gives security the gate alone, and a driver their trips", () => {
    expect(sees(["SECURITY"])).toEqual(["/milling/gate"]);
    const driver = sees(["DRIVER"]);
    expect(driver).toContain("/milling/deliveries");
    for (const href of ["/milling/rep/trip", "/milling/orders", "/milling/sales", "/milling/close-out"]) expect(driver).not.toContain(href);
  });

  it("gives the rep their trip, orders and customers, and no money pages", () => {
    const rep = sees(["SALES_REP"]);
    expect(rep).toEqual(expect.arrayContaining(["/milling/rep/trip", "/milling/orders", "/milling/visits", "/milling/collections"]));
    for (const href of ["/milling/close-out", "/milling/sales-desk", "/milling/audit", "/milling/price-lists"]) expect(rep).not.toContain(href);
  });

  it("gives the accountant the sales desk, close-out and the audit log; the manager the desk but not the money", () => {
    expect(sees(["ACCOUNTANT"], "FINANCE_OFFICER")).toEqual(expect.arrayContaining(["/milling/sales-desk", "/milling/close-out", "/milling/audit", "/milling/settings/costs"]));
    const manager = sees(["MANAGEMENT"]);
    expect(manager).toEqual(expect.arrayContaining(["/milling", "/milling/sales-desk", "/milling/deliveries"]));
    for (const href of ["/milling/close-out", "/milling/audit"]) expect(manager).not.toContain(href);
  });

  it("leaves the owner every row", () => {
    expect(sees([], "SUPERADMIN")).toEqual(MILL_ROW_HREFS.filter((href) => href.startsWith("/milling")));
  });
});
