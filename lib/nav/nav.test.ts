import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { activeNav, NAV_ALIASES } from "./match";
import { composeNav } from "./compose";
import { GROUP_LABEL, NAV_NODES, type NavKid } from "./registry";

const ROOT = path.resolve(__dirname, "../..");

function appRoutes(): RegExp[] {
  const routes: RegExp[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/^page\.(tsx|ts|jsx|js)$/.test(entry.name)) {
        const rel = path.relative(path.join(ROOT, "app"), dir).split(path.sep);
        const segments = rel.filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@"));
        const pattern = segments
          .map((s) => (/^\[\[?\.\.\./.test(s) ? ".*" : /^\[.*\]$/.test(s) ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
          .join("/");
        routes.push(new RegExp(`^/${pattern}$`));
      }
    }
  };
  walk(path.join(ROOT, "app"));
  return routes;
}

const allKids = (): Array<{ node: (typeof NAV_NODES)[number]; kid: NavKid | null }> =>
  NAV_NODES.flatMap((node) => [{ node, kid: null as NavKid | null }, ...(node.kids ?? []).map((kid) => ({ node, kid }))]);

describe("registry", () => {
  it("has unique ids", () => {
    const ids = allKids().map(({ node, kid }) => (kid ?? node).id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every destination one home: no two nodes share an address", () => {
    const seen = new Map<string, string>();
    for (const node of NAV_NODES) {
      const key = node.href;
      expect(seen.get(key), `${node.id} and ${seen.get(key)} share ${key}`).toBeUndefined();
      seen.set(key, node.id);
    }
  });

  it("enforces rule 1: at most six views under a destination row", () => {
    for (const node of NAV_NODES) {
      const views = node.views ?? node.kids ?? [];
      expect(views.length, `${node.id} has ${views.length} views (> 6)`).toBeLessThanOrEqual(6);
    }
  });

  it("gives every ledger row in LG-registry.dc.html a home", () => {
    const ledgerPath = path.join(ROOT, "docs/design/navigation-canvas/project/LG-registry.dc.html");
    const html = fs.readFileSync(ledgerPath, "utf8");
    const rowRegex = /<tr><td>([^<]+)<span class="a">([^<]+)<\/span><\/td><td>([^<]+)<\/td><td><span[^>]*>([^<]+)<\/span><\/td><td>([^<]*)<\/td><\/tr>/g;
    let match: RegExpExecArray | null;
    const ledgerRows: Array<{ todayLabel: string; todayAddress: string; now: string; whatHappens: string }> = [];
    while ((match = rowRegex.exec(html)) !== null) {
      ledgerRows.push({
        todayLabel: match[1]!.trim(),
        todayAddress: match[2]!.trim(),
        now: match[3]!.trim(),
        whatHappens: match[4]!.trim(),
      });
    }

    expect(ledgerRows.length).toBe(164);

    const allHrefs = new Set<string>();
    for (const n of NAV_NODES) {
      allHrefs.add(n.href);
      for (const l of n.live ?? []) allHrefs.add(l);
      for (const v of n.views ?? n.kids ?? []) {
        allHrefs.add(v.href);
        for (const l of v.live ?? []) allHrefs.add(l);
      }
    }
    for (const [alias, canonical] of Object.entries(NAV_ALIASES)) {
      allHrefs.add(alias);
      allHrefs.add(canonical);
    }

    const leavesTree = ledgerRows.filter((r) => r.whatHappens === "Leaves the tree");
    expect(leavesTree.map((r) => r.todayAddress)).toEqual([
      "/crm/cost-tracker",
      "/crm/knowledge",
      "/explore",
      "/build",
    ]);

    // Reports bar actions hold explore and build
    const reportsNode = NAV_NODES.find((n) => n.id === "reports");
    const barHrefs = (reportsNode?.barActions ?? []).map((a) => a.href);
    expect(barHrefs).toContain("/explore");
    expect(barHrefs).toContain("/build");

    const homedRows = ledgerRows.filter((r) => r.whatHappens !== "Leaves the tree");
    const unhomed: string[] = [];
    for (const row of homedRows) {
      const pathOnly = row.todayAddress.split("?")[0]!;
      const hasExact = allHrefs.has(row.todayAddress);
      const hasPath = Array.from(allHrefs).some((h) => h.split("?")[0] === pathOnly);
      if (!hasExact && !hasPath) {
        unhomed.push(`${row.todayLabel} (${row.todayAddress})`);
      }
    }
    expect(unhomed).toEqual([]);
  });

  it("keeps a child under its parent's address unless consolidating across legacy routes", () => {
    const consolidated = new Set(["work", "customers", "activities", "buying", "sales", "inventory", "attendance", "production", "settlement", "payruns", "disbursements", "statutory", "fiscal-exceptions", "reports"]);
    for (const node of NAV_NODES) {
      if (node.group === "books" || consolidated.has(node.id)) continue;
      for (const kid of node.kids ?? []) {
        expect(kid.href.startsWith(node.href), `${kid.id} ${kid.href} is not under ${node.href}`).toBe(true);
      }
    }
  });

  it("names a group label for every group a node uses", () => {
    for (const node of NAV_NODES) expect(GROUP_LABEL).toHaveProperty(node.group);
  });

  it("opens only pages that exist: the address each page is opened at has an app page", { timeout: 120_000 }, () => {
    const routes = appRoutes();
    const missing: string[] = [];
    for (const { node, kid } of allKids()) {
      const target = kid ?? node;
      for (const address of target.live ?? [target.href]) {
        const pathname = address.split("?")[0]!;
        if (!routes.some((r) => r.test(pathname))) missing.push(`${target.id}: ${address}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("lists pages that have not moved yet, so phase 9 is a to-do list that can reach zero", () => {
    const unmoved = allKids()
      .filter(({ node, kid }) => (kid ?? node).live)
      .map(({ node, kid }) => (kid ?? node).id);
    expect(unmoved.length).toBeGreaterThan(0);
  });
});

describe("composeNav", () => {
  const everything = () => true;
  const ids = (groups: ReturnType<typeof composeNav>) => groups.flatMap((g) => g.items.map((i) => i.id));

  it("draws groups in a fixed order: Home, the products, then the shared groups", () => {
    const groups = composeNav({ canOpen: everything, products: ["huchu", "tender"] });
    const order = groups.map((g) => g.id);
    expect(order[0]).toBe("top");
    expect(order.indexOf("huchu")).toBeLessThan(order.indexOf("tender"));
    expect(order.indexOf("tender")).toBeLessThan(order.indexOf("stock"));
    expect(order.slice(-2)).not.toContain("top");
  });

  it("hides what cannot be opened, never greys it", () => {
    const groups = composeNav({ canOpen: (href) => href.startsWith("/retail/sales") || href === "/" });
    expect(groups.map((g) => g.id)).toEqual(["top", "tender"]);
    expect(ids(groups)).not.toContain("deals");
  });

  it("drops a group with nothing left in it", () => {
    const groups = composeNav({ canOpen: (href) => href === "/" });
    expect(groups.map((g) => g.id)).toEqual(["top"]);
  });

  it("drops a parent whose own page is closed, even when a child is open", () => {
    // TR-destinations: every destination owns its address. A parent whose
    // page this person cannot open does not borrow a child's — the child is
    // its own destination, and the parent row would be that page twice.
    const groups = composeNav({ canOpen: (href) => href === "/retail/sales?state=held" });
    const sales = groups.flatMap((g) => g.items).find((i) => i.id === "sales");
    expect(sales).toBeUndefined();
  });

  it("collapses a parent with one visible child to a plain row", () => {
    const groups = composeNav({ canOpen: (href) => href === "/retail/shifts" });
    const shifts = groups.flatMap((g) => g.items).find((i) => i.id === "shifts");
    expect(shifts?.kids).toEqual([]);
    expect(shifts?.href).toBe("/retail/shifts");
  });

  it("keeps every child's address under its parent's, whatever the person may open", () => {
    const rights = [everything, (h: string) => h.startsWith("/crm"), (h: string) => /^\/(retail|books)/.test(h), (h: string) => h === "/retail/sales?state=held"];
    // Once every page has moved, there is no `live` and the rule holds for what is drawn.
    const consolidated = new Set(["work", "customers", "activities", "buying", "sales", "inventory", "attendance", "production", "settlement", "payruns", "disbursements", "statutory", "fiscal-exceptions", "reports"]);
    const homed = NAV_NODES.map((n) => ({ ...n, live: undefined, kids: n.kids?.map((k) => ({ ...k, live: undefined })) }));
    const home = new Map(NAV_NODES.map((n) => [n.id, n.href.split("?")[0]!]));
    for (const canOpen of rights) {
      for (const group of composeNav({ canOpen, nodes: homed })) {
        // Books' levels hold pages from several addresses (Sales: invoices, quotes, customers).
        if (group.id === "books") continue;
        for (const item of group.items) {
          if (consolidated.has(item.id)) continue;
          for (const kid of item.kids) {
            expect(kid.href.startsWith(home.get(item.id)!), `${kid.id} ${kid.href}`).toBe(true);
          }
        }
      }
    }
  });

  it("takes the first live address the person may open", () => {
    const groups = composeNav({ canOpen: (href) => href === "/crm/companies" || href === "/" || href === "/crm" });
    const customers = groups.flatMap((g) => g.items).find((i) => i.id === "customers");
    expect(customers?.href).toBe("/crm/companies");
  });

  it("uses a trade's own words", () => {
    const groups = composeNav({ canOpen: everything, labels: { activities: "Jobs" }, groupLabels: { crm: "Work" } });
    expect(groups.flatMap((g) => g.items).find((i) => i.id === "activities")?.label).toBe("Jobs");
    expect(groups.find((g) => g.id === "crm")?.label).toBe("Work");
  });

  it("never lets pressing a sibling change the list of top-level pages", () => {
    const groups = composeNav({ canOpen: everything });
    const topLevel = ids(groups);
    for (const group of groups) {
      for (const item of group.items) {
        for (const kid of item.kids) {
          // The tree is a function of the person alone; the page being looked at never enters it.
          expect(ids(composeNav({ canOpen: everything }))).toEqual(topLevel);
          expect(activeNav(groups, kid.href.split("?")[0]!, null)).not.toBeNull();
        }
      }
    }
  });
});

describe("activeNav", () => {
  const groups = composeNav({ canOpen: () => true });
  const query = (s: string) => new URLSearchParams(s);

  it("picks the parent when the child that shared its address is folded into it", () => {
    // The dedupe drops a kid of the parent's own address — the parent opens it —
    // so the parent is the row that stands for the page.
    expect(activeNav(groups, "/retail/sales", query(""))).toMatchObject({ nodeId: "sales", kidId: null });
  });

  it("picks a child by its query", () => {
    expect(activeNav(groups, "/retail/sales", query("state=held"))).toMatchObject({ nodeId: "sales", kidId: "sales-held" });
  });

  it("matches a page under a node's address to that node", () => {
    expect(activeNav(groups, "/retail/laybys/L-12", query(""))).toMatchObject({ nodeId: "laybys", kidId: null });
  });

  it("answers null where no node stands for the page", () => {
    expect(activeNav(groups, "/nowhere/at/all", query(""))).toBeNull();
  });
});
