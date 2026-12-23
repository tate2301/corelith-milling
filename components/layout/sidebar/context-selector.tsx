"use client";

import * as React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";

import { useOptionalShellNav } from "@/components/layout/shell-nav";
import type { NavIconName } from "@/lib/nav/registry";
import { normalizeContext } from "@/lib/nav/compose";
import {
  shouldShowIndustrySelector,
  type EligibleIndustry,
} from "@/lib/workspace-products";
import { cn } from "@/lib/utils";

import { ChromeIcon, NavIcon } from "./parts";
import styles from "./sidebar.module.css";

export type ContextSelectorProps = {
  eligibleIndustries?: readonly EligibleIndustry[];
  activeContext?: string | null;
  onSelectContext?: (ctx: string | null) => void;
  compact?: boolean;
};

export function industryIcon(id: string): NavIconName {
  const norm = normalizeContext(id) ?? id.toLowerCase();
  if (norm === "gold-operations" || norm === "huchu" || norm === "gold") return "gold-room";
  if (norm === "retail-operations" || norm === "tender" || norm === "retail") return "receipt";
  if (norm === "school-operations" || norm === "campus" || norm === "schools") return "pupil";
  return "home";
}

/**
 * Industry context selector (CX-menu.dc.html, CX-overview.dc.html, TR-slots Slot 2):
 * Only rendered when the workspace owns 2+ accessible industries.
 * Returns null if eligibleIndustries.length <= 1.
 */
export function ContextSelector(props: ContextSelectorProps) {
  const nav = useOptionalShellNav();
  const eligibleIndustries = props.eligibleIndustries ?? nav?.eligibleIndustries ?? [];
  const activeContext = props.activeContext !== undefined ? props.activeContext : nav?.activeContext ?? null;
  const onSelectContext = props.onSelectContext ?? nav?.setActiveContext;

  if (!shouldShowIndustrySelector(eligibleIndustries)) {
    return null;
  }

  const norm = normalizeContext(activeContext);
  const isOverview = norm === "overview";
  const activeIndustry = !isOverview && norm
    ? eligibleIndustries.find((ind) => normalizeContext(ind.id) === norm || ind.group === norm)
    : eligibleIndustries[0];

  const currentLabel = isOverview ? "Company overview" : (activeIndustry?.label ?? "Company overview");
  const currentIcon = isOverview ? "home" : (activeIndustry ? industryIcon(activeIndustry.id) : "home");

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={styles.ctx}
          aria-haspopup="menu"
          aria-label={`Industry, ${currentLabel}`}
        >
          <NavIcon name={currentIcon} className={styles.ic} />
          <span className={styles.lbl}>{currentLabel}</span>
          <ChromeIcon name="switch" className={cn(styles.ic14, styles.sel)} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={cn(styles.selMenu, "cx")}
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
        >
          <div className={styles.flyHead}>Industry</div>
          <DropdownMenu.Item
            className={styles.pick}
            aria-current={isOverview ? "true" : undefined}
            onSelect={() => onSelectContext?.("overview")}
          >
            <NavIcon name="home" className={styles.ic} />
            <span className={styles.lbl}>Company overview</span>
            {isOverview ? <ChromeIcon name="ready" className={styles.ic14} /> : null}
          </DropdownMenu.Item>
          <div className={styles.pickSep} />
          {eligibleIndustries.map((ind) => {
            const isActive = !isOverview && activeIndustry?.id === ind.id;
            return (
              <DropdownMenu.Item
                key={ind.id}
                className={styles.pick}
                aria-current={isActive ? "true" : undefined}
                onSelect={() => onSelectContext?.(ind.id)}
              >
                <NavIcon name={industryIcon(ind.id)} className={styles.ic} />
                <span className={styles.lbl}>{ind.label}</span>
                {isActive ? <ChromeIcon name="ready" className={styles.ic14} /> : null}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
