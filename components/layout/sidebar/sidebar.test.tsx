// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { composeNav } from "@/lib/nav/compose";
import { activeNav } from "@/lib/nav/match";
import { NO_PREFS, type NavPrefs } from "@/lib/nav/prefs";
import { GROUP_LABEL } from "@/lib/nav/registry";
import type { EligibleIndustry } from "@/lib/workspace-products";

import { Sidebar } from "./sidebar";
import { ContextSelector } from "./context-selector";
import { NavRow, MAX_NAV_VIEWS } from "./nav-row";
import { ReportsHeaderActions } from "@/components/reports/reports-header";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const groups = composeNav({ canOpen: () => true });
const nodes = groups.flatMap((group) => group.items);
// A node whose name no other node shares (Retail and Books both have a Sales).
const first = nodes.find((node) => node.kids.length > 0 && nodes.filter((other) => other.label === node.label).length === 1)!;

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function setup(prefs: NavPrefs = NO_PREFS, pathname = "/") {
  const onPref = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <Sidebar
        groups={groups}
        active={activeNav(groups, pathname, null)}
        pathname={pathname}
        badges={{}}
        prefs={prefs}
        onPref={onPref}
        switcher={<span>switcher</span>}
        foot={<span>foot</span>}
      />,
    );
  });
  return onPref;
}

const links = () => [...host!.querySelectorAll("a")].map((a) => a.textContent?.trim());
const button = (label: string) => host!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? [...host!.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;

describe("Sidebar", () => {
  it("draws each node the person has as a link", () => {
    setup();
    expect(host!.querySelector('aside[aria-label="Main"] nav[aria-label="Workspace"]')).toBeTruthy();
    expect(links()).toContain(first.label);
  });

  it("opens a node's children from its toggle and tells the preference", () => {
    const onPref = setup();
    act(() => button(`${first.label}, open`).click());
    expect(onPref).toHaveBeenCalledWith("opened", first.id);
  });

  it("shows the children of an open node and marks the page's own child", () => {
    const kid = first.kids[0]!;
    setup({ ...NO_PREFS, opened: [first.id] }, kid.href);
    const current = host!.querySelector('a[aria-current="page"]');
    expect(current?.textContent?.trim()).toBe(kid.label);
  });

  it("lifts pinned nodes and pages under Pinned, after the groups", () => {
    setup({ ...NO_PREFS, pinned: [first.id], pages: [{ href: "/records/customers/c1", label: "Tawanda Moyo", icon: null }] });
    const heads = [...host!.querySelectorAll("nav > div > button[aria-expanded]")].map((b) => b.textContent?.trim());
    expect(heads.at(-1)).toBe("Pinned");
    const after = links().slice(-2);
    expect(after).toEqual([first.label, "Tawanda Moyo"]);
  });

  it("folds a group to its name from its head", () => {
    const onPref = setup();
    const group = groups.find((entry) => entry.id !== "top")!;
    act(() => button(group.label).click());
    expect(onPref).toHaveBeenCalledWith("folded", group.id);
  });

  it("offers the owner one row that adds what the workspace has not bought", () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        <Sidebar groups={groups} active={null} pathname="/" badges={{}} prefs={NO_PREFS} onPref={() => {}} switcher={null} foot={null} addHref="/preferences/organization/billing" />,
      );
    });
    expect(host.querySelector('a[href="/preferences/organization/billing"]')?.textContent).toBe("Add Books, People and more");
  });

  it("keeps hidden nodes in More until it is opened", () => {
    setup({ ...NO_PREFS, hidden: [first.id] });
    expect(links()).not.toContain(first.label);
    act(() => [...host!.querySelectorAll("button")].find((b) => b.textContent?.startsWith("More"))!.click());
    expect(links()).toContain(first.label);
  });

  describe("Phase 4 — Sidebar parts", () => {
    it("P4-01 & P4-02: ContextSelector returns null when <= 1 eligible industry", () => {
      const singleIndustry: EligibleIndustry[] = [
        { id: "retail-operations", group: "tender", label: "The floor", href: "/retail" },
      ];
      host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
      act(() => {
        root!.render(<ContextSelector eligibleIndustries={singleIndustry} />);
      });
      expect(host.querySelector("button")).toBeNull();
    });

    it("P4-02: ContextSelector renders trigger button when 2+ eligible industries", () => {
      const twoIndustries: EligibleIndustry[] = [
        { id: "retail-operations", group: "tender", label: "The floor", href: "/retail" },
        { id: "gold-operations", group: "huchu", label: "The mine", href: "/gold" },
      ];
      host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
      act(() => {
        root!.render(<ContextSelector eligibleIndustries={twoIndustries} activeContext="retail-operations" />);
      });
      const trigger = host.querySelector('button[aria-haspopup="menu"]');
      expect(trigger).not.toBeNull();
      expect(trigger?.textContent).toContain("The floor");
    });

    it("P4-03: NavRow enforces 6-view cap (TR-slots Rule 1)", () => {
      const nodeWith8Views = {
        id: "test-node",
        label: "Many Views",
        icon: "records" as const,
        href: "/test",
        group: "stock" as const,
        kids: [
          { id: "v1", label: "View 1", href: "/test/1", icon: "records" as const },
          { id: "v2", label: "View 2", href: "/test/2", icon: "records" as const },
          { id: "v3", label: "View 3", href: "/test/3", icon: "records" as const },
          { id: "v4", label: "View 4", href: "/test/4", icon: "records" as const },
          { id: "v5", label: "View 5", href: "/test/5", icon: "records" as const },
          { id: "v6", label: "View 6", href: "/test/6", icon: "records" as const },
          { id: "v7", label: "View 7", href: "/test/7", icon: "records" as const },
          { id: "v8", label: "View 8", href: "/test/8", icon: "records" as const },
        ],
      };
      host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
      act(() => {
        root!.render(
          <NavRow
            node={nodeWith8Views}
            active={null}
            badges={{}}
            open={true}
            onToggle={() => {}}
          />,
        );
      });
      // Top link + max 6 views = 7 total links
      const renderedLinks = host.querySelectorAll("a");
      expect(renderedLinks.length).toBe(1 + MAX_NAV_VIEWS);
      expect(MAX_NAV_VIEWS).toBe(6);
    });

    it("P4-04 & P4-05: Preserves canonical primary and shared group labels in registry", () => {
      // Primary industry labels
      expect(GROUP_LABEL.tender).toBe("The floor");
      expect(GROUP_LABEL.campus).toBe("School");
      expect(GROUP_LABEL.huchu).toBe("The mine");
      expect(GROUP_LABEL.assets).toBe("The workshop");
      expect(GROUP_LABEL.payroll).toBe("Payroll");

      // Shared groups
      expect(GROUP_LABEL.stock).toBe("Stock and buying");
      expect(GROUP_LABEL.books).toBe("Finance");
      expect(GROUP_LABEL.people).toBe("People");
      expect(GROUP_LABEL.insights).toBe("Reports");
    });

    it("P4-06: Sidebar renders Slot 8 Plans and apps row when showPlans is true", () => {
      host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
      act(() => {
        root!.render(
          <Sidebar
            groups={groups}
            active={null}
            pathname="/"
            badges={{}}
            prefs={NO_PREFS}
            onPref={() => {}}
            switcher={<span>switcher</span>}
            foot={<span>foot</span>}
            showPlans={true}
          />,
        );
      });
      const plansLink = host.querySelector('a[href="/plans"]');
      expect(plansLink).not.toBeNull();
      expect(plansLink?.textContent).toContain("Plans and apps");
    });

    it("P4-07: ReportsHeaderActions renders Explore (/explore) and Build (/build) buttons", () => {
      host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
      act(() => {
        root!.render(<ReportsHeaderActions />);
      });
      const exploreLink = host.querySelector('a[href="/explore"]');
      const buildLink = host.querySelector('a[href="/build"]');
      expect(exploreLink).not.toBeNull();
      expect(exploreLink?.textContent).toContain("Explore");
      expect(buildLink).not.toBeNull();
      expect(buildLink?.textContent).toContain("Build");
    });
  });
});
