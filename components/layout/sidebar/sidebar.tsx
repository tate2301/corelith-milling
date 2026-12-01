"use client";

import * as React from "react";
import Link from "next/link";

import type { ComposedGroup, ComposedNode } from "@/lib/nav/compose";
import type { ActiveNav } from "@/lib/nav/match";
import { arrange, type NavListKey, type NavPrefs, type PinnedPage } from "@/lib/nav/prefs";
import { NAV_NODES } from "@/lib/nav/registry";
import { cn } from "@/lib/utils";

import { NavRow } from "./nav-row";
import { ChromeIcon, NavIcon } from "./parts";
import styles from "./sidebar.module.css";

export type SidebarProps = {
  groups: ComposedGroup[];
  active: ActiveNav | null;
  /** The page being looked at, for a pinned record or view. */
  pathname: string;
  badges: Record<string, string>;
  prefs: NavPrefs;
  onPref: (key: NavListKey, id: string) => void;
  /** The switcher at the top. */
  switcher: React.ReactNode;
  /** Optional industry context selector under the switcher (TR-slots Slot 2). */
  contextSelector?: React.ReactNode;
  /** The foot. */
  foot: React.ReactNode;
  /** Where the owner adds what the workspace has not bought; null for everyone else. */
  addHref?: string | null;
  /** Whether to show the Plans and apps row in Slot 8. */
  showPlans?: boolean;
  /** Closes the sidebar once a destination is chosen (the phone's More). */
  onNavigate?: () => void;
  /** The shelves a module keeps for the person (the CRM's saved views), under the groups. */
  extra?: React.ReactNode;
  /** The phone's More: the whole screen, 44px rows, group names that do not fold. */
  phone?: boolean;
};

/**
 * The sidebar, one tree for the whole platform (SB-owner.dc.html, TR-slots): the
 * switcher, optional context selector, Home and My work, primary industry group,
 * Sales, shared groups, Pinned, More, Plans and apps, then the foot.
 */
export function Sidebar({
  groups,
  active,
  pathname,
  badges,
  prefs,
  onPref,
  switcher,
  contextSelector,
  foot,
  addHref,
  showPlans = false,
  onNavigate,
  extra,
  phone = false,
}: SidebarProps) {
  const arranged = React.useMemo(() => arrange(groups, prefs, active?.nodeId ?? null), [groups, prefs, active?.nodeId]);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const pinnedShut = !phone && prefs.folded.includes("pinned");

  const plansNode = React.useMemo<ComposedNode>(() => {
    const registryPlans = NAV_NODES.find((n) => n.id === "plans")!;
    const rawViews = (registryPlans.views ?? registryPlans.kids ?? []) as ComposedNode["kids"];
    return {
      ...registryPlans,
      kids: rawViews,
      views: rawViews,
    };
  }, []);

  const row = (node: ComposedNode) => (
    <NavRow
      key={node.id}
      node={node}
      active={active}
      badges={badges}
      open={phone ? false : prefs.opened.includes(node.id) || active?.nodeId === node.id}
      onToggle={() => onPref("opened", node.id)}
      onNavigate={onNavigate}
      phone={phone}
    />
  );

  const head = (id: string, label: string, shut: boolean) =>
    phone ? (
      <div className={cn(styles.grpHead, styles.grpLabel)}>{label}</div>
    ) : (
      <button type="button" className={cn(styles.grpHead, shut && styles.isShut)} aria-expanded={!shut} onClick={() => onPref("folded", id)}>
        {label}
        <ChromeIcon name="caret" className={cn(styles.ic12, styles.chev)} />
      </button>
    );

  return (
    <aside className={cn(styles.sb, phone && styles.phone)} aria-label="Main">
      {switcher}
      {contextSelector}
      <div className={styles.scroll}>
        <nav className={styles.tree} aria-label="Workspace">
          {arranged.groups.map((group) => {
            if (group.id === "top") {
              if (phone) return null;
              return (
                <div key={group.id} className={styles.grp}>
                  {group.items.map(row)}
                </div>
              );
            }
            const shut = !phone && prefs.folded.includes(group.id) && !group.items.some((node) => node.id === active?.nodeId);
            return (
              <div key={group.id} className={styles.grp}>
                {group.label ? head(group.id, group.label, shut) : null}
                {shut ? null : group.items.map(row)}
              </div>
            );
          })}
          {arranged.pinned.length + arranged.pages.length > 0 ? (
            <div className={styles.grp}>
              {head("pinned", "Pinned", pinnedShut)}
              {pinnedShut ? null : (
                <>
                  {arranged.pinned.map(row)}
                  {arranged.pages.map((page) => (
                    <PageRow key={page.href} page={page} current={page.href === pathname} onNavigate={onNavigate} />
                  ))}
                </>
              )}
            </div>
          ) : null}
          {arranged.more.length > 0 ? (
            <div className={styles.grp}>
              <div className={cn(styles.it, styles.hasChev, moreOpen && styles.isOpen)}>
                <button type="button" className={styles.itLink} aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
                  <ChromeIcon name="more" className={styles.ic} />
                  <span className={styles.lbl}>More</span>
                  <span className={styles.cnt}>{arranged.more.length}</span>
                </button>
                <span className={styles.chevBtn} aria-hidden="true">
                  <ChromeIcon name="caret" className={cn(styles.ic12, styles.chev)} />
                </span>
              </div>
              {moreOpen ? arranged.more.map(row) : null}
            </div>
          ) : null}
          {/* Slot 8: Plans and apps */}
          {showPlans ? (
            <div className={styles.grp}>
              {row(plansNode)}
            </div>
          ) : addHref ? (
            <div className={styles.grp}>
              <Link href={addHref} className={styles.add} onClick={onNavigate}>
                <ChromeIcon name="add" className={styles.ic} />
                <span>Add Books, People and more</span>
              </Link>
            </div>
          ) : null}
          {extra}
        </nav>
      </div>
      {foot}
    </aside>
  );
}

/** A record or a view the person pinned. */
function PageRow({ page, current, onNavigate }: { page: PinnedPage; current: boolean; onNavigate?: () => void }) {
  return (
    <div className={cn(styles.it, current && styles.current)}>
      <Link href={page.href} className={styles.itLink} aria-current={current ? "page" : undefined} onClick={onNavigate}>
        <NavIcon name={page.icon ?? "bookmark"} className={styles.ic} />
        <span className={styles.lbl}>{page.label}</span>
      </Link>
    </div>
  );
}
