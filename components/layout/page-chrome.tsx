"use client";

import * as React from "react";

import type { IconName } from "@/components/core";

/**
 * What the page header says this page is (00-foundations 5.3.5).
 *
 * Back link, title, then a record's reference or a list's sub and sub link.
 * A page that sets none is named by its nav item.
 */
/** One breadcrumb: a label that names where it is, and where it opens. */
export type PageCrumb = { label: string; href?: string };

export type PageIdentity = {
  title: string;
  /** A page-provided mark, in place of its route icon. */
  icon?: React.ReactNode;
  back?: { href: string; label: string };
  /** A record's reference — `PO-0003`, `SH-00242` — in mono after its name. */
  reference?: string | null;
  /**
   * The page is showing its own title right now (a record's header, before it
   * scrolls away), so the bar leaves the name out and takes it over once the
   * header has gone.
   */
  titleInView?: boolean;
  /** A list's one-line explanation, in `--ink-3`. */
  sub?: string | null;
  /** A link after the sub ("Edit the rules"). */
  subLink?: { href: string; label: string } | null;
  /**
   * The page's breadcrumbs, before its title (SE-detail): "Settings / Shop /
   * Till rules" — where it is in the surface, not where the URL goes.
   */
  crumbs?: PageCrumb[] | null;
  /**
   * After the reference, in its mono: the one thing the page is about, as a
   * menu of the others (End of day's site, with more than one).
   */
  picker?: PagePicker | null;
};

export type PagePicker = { label: string; options: Array<{ key: string; label: string; href: string }> };

/**
 * The selection's dock (AB-Record): "The bar does not change. Actions for the
 * selection dock beneath it." A list that has rows picked registers them here,
 * and the strip draws under the app bar — the count, the actions, and ✕.
 */
export type PageSelection = {
  /** How many rows are picked. */
  count: number;
  /** Clears the selection — the strip's ✕. */
  onClear: () => void;
  /** The selection's actions, beside the count (Approve, Print, Export). */
  children: React.ReactNode;
};

/**
 * The page's one primary action, at the right of the header. A create action
 * carries the plus; a record verb does not. It goes to `href`, opens the sheet
 * `?sheet=<kind>` over this page, or runs `onClick`. On a phone a create
 * action is the 44px plus and a verb is the first item of ⋯.
 */
export type PagePrimary = {
  label: string;
  /** "plus" for a New; a verb primary names its own (Upload a statement: "upload2"). */
  icon?: IconName;
  href?: string;
  sheet?: string;
  onClick?: () => void;
  /** Why it cannot be pressed yet: drawn disabled, the reason its tooltip ("2 things before closing"). */
  disabled?: string;
  /** It is working (Saving): the label stays and a spinner leads it. */
  busy?: boolean;
  /** A menu under it instead of one action ("+ New bundle or pack": a pack, a bundle, a buy-more deal). */
  menu?: Array<{ label: string; href: string }>;
  /**
   * The key it shows and answers to (design/core-modules/spec/shortcuts.md).
   * A New (`icon: "plus"`) takes N unless it names another.
   */
  shortcut?: string;
};

/**
 * One item of the page's ⋯ on a phone, when the page lists its actions as
 * items rather than letting the header fold its controls (a record: its
 * action group and its ⋯ as one menu, 5.6.2).
 */
export type PageMenuItem = {
  key: string;
  label: string;
  danger?: boolean;
  sub?: string;
  onSelect: () => void;
};

type PageChromeContextValue = {
  actions: React.ReactNode;
  setActions: (actions: React.ReactNode) => void;
  phoneMenu: PageMenuItem[] | null;
  setPhoneMenu: (items: PageMenuItem[] | null) => void;
  identity: PageIdentity | null;
  setIdentity: (identity: PageIdentity | null) => void;
  primary: PagePrimary | null;
  setPrimary: (primary: PagePrimary | null) => void;
  selection: PageSelection | null;
  setSelection: (selection: PageSelection | null) => void;
};

const PageChromeContext = React.createContext<PageChromeContextValue | null>(null);

function PageChromeProvider({ children }: { children: React.ReactNode }) {
  const [actions, setActions] = React.useState<React.ReactNode>(null);
  const [phoneMenu, setPhoneMenu] = React.useState<PageMenuItem[] | null>(null);
  const [identity, setIdentity] = React.useState<PageIdentity | null>(null);
  const [primary, setPrimary] = React.useState<PagePrimary | null>(null);
  const [selection, setSelection] = React.useState<PageSelection | null>(null);

  const value = React.useMemo(
    () => ({ actions, setActions, phoneMenu, setPhoneMenu, identity, setIdentity, primary, setPrimary, selection, setSelection }),
    [actions, phoneMenu, identity, primary, selection],
  );

  return <PageChromeContext.Provider value={value}>{children}</PageChromeContext.Provider>;
}

function usePageChrome() {
  const context = React.useContext(PageChromeContext);
  if (!context) {
    throw new Error("usePageChrome must be used within PageChromeProvider");
  }
  return context;
}

/**
 * The chrome of the page this sits in, when there is one — null inside a
 * dialog or anywhere else the shell's bar does not reach, so a component can
 * fall back to its own placement instead of throwing.
 */
function useOptionalPageChrome() {
  return React.useContext(PageChromeContext);
}

/**
 * Registers this page's identity, actions and primary with the page header.
 *
 * Renders nothing. Children are the page's own controls (a record's action
 * group and ⋯, a dashboard's Export); `primary` is its one orange button.
 *
 * Safe to render on every page render even though `children` is a fresh
 * element each time: `AppShell` receives the page as a `children` prop from a
 * server layout, so its element identity survives the provider's re-render and
 * React bails out of re-rendering the page subtree. Break that and this turns
 * into a render loop.
 */
function PageChrome({
  title,
  icon,
  reference,
  titleInView,
  backHref,
  backLabel,
  sub,
  subLink,
  crumbs,
  picker,
  primary,
  phoneMenu,
  children,
}: {
  title?: string | null;
  icon?: React.ReactNode;
  reference?: string | null;
  /** See `PageIdentity.titleInView`. */
  titleInView?: boolean;
  /** Where "up" goes. Both this and `backLabel` are needed for a back link. */
  backHref?: string;
  backLabel?: string;
  sub?: string | null;
  subLink?: { href: string; label: string } | null;
  /** See `PageIdentity.crumbs`. */
  crumbs?: Array<{ label: string; href?: string }> | null;
  picker?: PagePicker | null;
  primary?: PagePrimary | null;
  /** The phone's ⋯ items in place of the folded `children`. */
  phoneMenu?: PageMenuItem[] | null;
  /** The page's actions, rendered in the header. */
  children?: React.ReactNode;
}) {
  const { setActions, setIdentity, setPrimary, setPhoneMenu } = usePageChrome();
  const subLinkHref = subLink?.href;
  const subLinkLabel = subLink?.label;
  // By value: the page draws a fresh picker each render.
  const pickerKey = picker ? JSON.stringify(picker) : null;

  React.useEffect(() => {
    if (title && title.trim().length > 0) {
      setIdentity({
        title,
        icon,
        reference,
        titleInView,
        sub,
        subLink: subLinkHref && subLinkLabel ? { href: subLinkHref, label: subLinkLabel } : null,
        crumbs: crumbs ?? null,
        picker: pickerKey ? (JSON.parse(pickerKey) as PagePicker) : null,
        back: backHref && backLabel ? { href: backHref, label: backLabel } : undefined,
      });
      return () => setIdentity(null);
    }
  }, [title, icon, reference, titleInView, sub, subLinkHref, subLinkLabel, crumbs, pickerKey, backHref, backLabel, setIdentity]);

  React.useEffect(() => {
    // Left undefined, this component is only claiming the title — some other
    // component on the page owns the actions, and clearing them here would
    // race it.
    if (children === undefined) return;
    setActions(children);
    return () => setActions(null);
  }, [children, setActions]);

  React.useEffect(() => {
    if (phoneMenu === undefined) return;
    setPhoneMenu(phoneMenu);
    return () => setPhoneMenu(null);
  }, [phoneMenu, setPhoneMenu]);

  React.useEffect(() => {
    if (primary === undefined) return;
    setPrimary(primary);
    return () => setPrimary(null);
  }, [primary, setPrimary]);

  return null;
}

/** Actions only, for pages whose title still comes from the nav. */
function PageActions({ children }: { children: React.ReactNode }) {
  const { setActions } = usePageChrome();

  React.useEffect(() => {
    setActions(children);
    return () => setActions(null);
  }, [children, setActions]);

  return null;
}

export { PageChromeProvider, PageChrome, PageActions, usePageChrome, useOptionalPageChrome };
