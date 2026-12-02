import { Bell, Check, CircleDottedLine, ListBullets, PushPin } from "@/lib/icons";

import type { NavItem } from "@/lib/navigation";

/**
 * Vane's own pages (the tree board, `/vane`). Vane is a layer, not a
 * destination (WK-vane): no row in the sidebar's tree points at these —
 * cards, the panel, notifications and the app bar's mark are how a person
 * reaches them — but while one of them is open the module panel still lists
 * them, and the page header still shows each its own mark.
 */
export const VANE_PAGES: NavItem[] = [
  { href: "/vane", label: "For you", icon: PushPin, exact: true },
  { href: "/vane/working", label: "Working on", icon: CircleDottedLine },
  { href: "/vane/plans", label: "Plans", icon: ListBullets },
  { href: "/vane/done", label: "Done", icon: Check },
  { href: "/vane/muted", label: "Muted", icon: Bell },
];

export function isVanePath(pathname: string): boolean {
  return pathname === "/vane" || pathname.startsWith("/vane/");
}

/** The page of Vane's a path is on: For you only at `/vane` itself, the others with what is under them. */
export function vanePageFor(pathname: string): string | null {
  if (pathname === "/vane") return "/vane";
  return VANE_PAGES.find((page) => !page.exact && (pathname === page.href || pathname.startsWith(`${page.href}/`)))?.href ?? null;
}