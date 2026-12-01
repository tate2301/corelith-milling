"use client";

import * as React from "react";
import Link from "next/link";

import type { ComposedNode } from "@/lib/nav/compose";
import type { ActiveNav } from "@/lib/nav/match";
import { cn } from "@/lib/utils";

import { ChromeIcon, NavIcon } from "./parts";
import styles from "./sidebar.module.css";

export const MAX_NAV_VIEWS = 6;

export type NavRowProps = {
  node: ComposedNode;
  active: ActiveNav | null;
  badges: Record<string, string>;
  open: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
  phone?: boolean;
};

/** What waits in a level: the counts of its open rows, summed. */
function levelCount(node: ComposedNode, badges: Record<string, string>): string | null {
  if (node.group !== "books" || node.kids.length === 0) return null;
  const total = node.kids.reduce((sum, kid) => sum + (Number(badges[kid.href] ?? 0) || 0), 0);
  return total > 0 ? String(total) : null;
}

/**
 * Destination row (TR-slots Rule 1):
 * A row is one destination. Its views are local, opened inside the page as tabs.
 * The tree opens at most six views under a row (`MAX_NAV_VIEWS = 6`).
 */
export function NavRow({
  node,
  active,
  badges,
  open,
  onToggle,
  onNavigate,
  phone = false,
}: NavRowProps) {
  const here = active?.nodeId === node.id;
  const current = here && active?.kidId === null;
  // Rule 1: at most six views under a row
  const rawViews = node.views ?? node.kids ?? [];
  const views = rawViews.slice(0, MAX_NAV_VIEWS);
  const kids = views.length > 0;
  const branch = here && !current;
  const count = levelCount(node, badges) ?? badges[node.href];

  return (
    <>
      <div
        className={cn(
          styles.it,
          kids && styles.hasChev,
          current && styles.current,
          branch && styles.inBranch,
          kids && open && styles.isOpen,
        )}
      >
        <Link
          href={node.href}
          className={styles.itLink}
          aria-current={current ? "page" : undefined}
          onClick={onNavigate}
        >
          <NavIcon name={node.icon} className={styles.ic} />
          <span className={styles.lbl}>{node.label}</span>
          {count ? <span className={styles.cnt}>{count}</span> : null}
        </Link>
        {kids ? (
          phone ? (
            <span className={styles.chevBtn} aria-hidden="true">
              <ChromeIcon name="caret" className={cn(styles.ic12, styles.chev)} />
            </span>
          ) : (
            <button
              type="button"
              className={styles.chevBtn}
              aria-expanded={open}
              aria-label={`${node.label}, ${open ? "close" : "open"}`}
              onClick={onToggle}
            >
              <ChromeIcon name="caret" className={cn(styles.ic12, styles.chev)} />
            </button>
          )
        ) : null}
      </div>
      {kids && open ? (
        <div className={styles.kids}>
          {views.map((kid) => {
            const on = here && active?.kidId === kid.id;
            return (
              <Link
                key={kid.id}
                href={kid.href}
                className={cn(styles.kid, on && styles.current)}
                aria-current={on ? "page" : undefined}
                onClick={onNavigate}
              >
                <NavIcon name={kid.icon} className={styles.ic14} />
                <span className={styles.lbl}>{kid.label}</span>
                {badges[kid.href] ? <span className={styles.cnt}>{badges[kid.href]}</span> : null}
                {kid.management ? (
                  <span className={styles.out} aria-label="opens Management">
                    ↗
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ) : null}
    </>
  );
}

export { NavRow as NodeRow };
