"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { AppSidebar } from "@/components/layout/app-sidebar";
import { PhoneBar } from "@/components/layout/sidebar/phone-bar";
import { useNavPrefs } from "@/components/layout/sidebar/use-nav-prefs";
import { GlobalCommandBar } from "@/components/layout/command-bar/global-command-bar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { PageChromeProvider } from "@/components/layout/page-chrome";
import { PageHeader } from "@/components/layout/page-header";
import { PurchaseBanner } from "@/components/plans/purchase-banner";
import { RoleRefusal } from "@/components/layout/role-refusal";
import {
  ShellNavProvider,
  useShellNav,
  WorkspaceBrandContext,
  type ShopConditions,
  type WorkspaceBrand,
} from "@/components/layout/shell-nav";
import { ShellProvider, useShell } from "@/components/layout/shell-state";
import { OnboardingProvider } from "@/components/onboarding/onboarding-provider";
import { builderSurface, type BuilderSurface } from "@/lib/builder/paths";
import { isPublicPath } from "@/lib/public-routes";
import { SignInAsBanner } from "@/components/sign-in-as/sign-in-as-banner";
import { isCountPhonePath } from "@/lib/retail/stock/count-paths";
import { RecordPeekHost, RecordPeekProvider } from "@/components/records/record-peek";
import { RecordTrailProvider } from "@/components/records/record-trail";
import { SheetHost } from "@/components/sheet-form/sheet-host";
import { LiveStream } from "@/components/layout/live-stream";
import { VanePanel } from "@/components/vane/vane-panel";
import { BooksScope, isBooksPath } from "@/components/books/books-scope";
import { EmergencyAlertProvider } from "@/components/alerts/emergency-alert-host";

/**
 * The shell every signed-in page sits in (00-foundations 5.3.1):
 *
 *   rail 56 │ module panel 240 │ header 48 / the page
 *
 * Only the page's own scroll regions scroll; the header never does.
 */
export function AppShell({
  children,
  hostPortalPath,
  workspaceBrand,
  defaultPanelOpen = true,
  shopConditions = null,
}: {
  children: React.ReactNode;
  hostPortalPath?: string | null;
  workspaceBrand?: WorkspaceBrand | null;
  /** The `sidebar:state` cookie, read by the root layout. */
  defaultPanelOpen?: boolean;
  /** The shop facts retail nav items wait on, worked out by the root layout. */
  shopConditions?: ShopConditions | null;
}) {
  const pathname = usePathname();
  const isAuthRoute = pathname === "/login";
  // "/" is the marketing home on the marketing domain. On a tenant host the
  // root redirects before rendering, so it never reaches the shell.
  const isMarketingRoute =
    pathname === "/" || pathname === "/home" || pathname.startsWith("/home/");
  const isPortalRoute =
    pathname.startsWith("/portal/") ||
    hostPortalPath === "/portal/student" ||
    hostPortalPath === "/portal/parent" ||
    hostPortalPath === "/portal/teacher" ||
    hostPortalPath === "/portal/pos";
  const isAdminRoute = pathname.startsWith("/admin");
  // A quote link, an intake form, a site brief: opened by somebody with no
  // account here, who has no use for the workspace's navigation.
  const isPublicRoute = isPublicPath(pathname);
  // The preview host control page.
  const isPreviewHostRoute = pathname === "/preview-host";
  // The phone count, full screen like the till: the counter's, whatever their role.
  const isCountPhoneRoute = isCountPhonePath(pathname);
  // A builder takes the page: the whole window, or all of it but the rail.
  const builder = builderSurface(pathname);

  if (
    isAuthRoute ||
    isMarketingRoute ||
    isPortalRoute ||
    isAdminRoute ||
    isPublicRoute ||
    isPreviewHostRoute ||
    isCountPhoneRoute ||
    builder === "full"
  ) {
    return (
      <WorkspaceBrandContext.Provider value={workspaceBrand ?? null}>
        <div className="min-h-screen bg-background">{children}</div>
      </WorkspaceBrandContext.Provider>
    );
  }

  return (
    <ShellProvider defaultPanelOpen={defaultPanelOpen}>
      <ShellNavProvider brand={workspaceBrand} shopConditions={shopConditions}>
        <PageChromeProvider>
          <BooksScope active={isBooksPath(pathname)}>
            <EmergencyAlertProvider>
              <ShellFrame builder={builder}>{children}</ShellFrame>
            </EmergencyAlertProvider>
          </BooksScope>
        </PageChromeProvider>
      </ShellNavProvider>
    </ShellProvider>
  );
}

function ShellFrame({ children, builder }: { children: React.ReactNode; builder: BuilderSurface | null }) {
  const { width, drawerOpen, setDrawerOpen } = useShell();
  const { pending, refused, groups, active, companyName, badges, phoneRows } = useShellNav();
  const { prefs } = useNavPrefs(companyName);
  const phoneBar =
    width === "phone" ? (
      <PhoneBar
        groups={groups}
        active={active}
        prefs={prefs}
        badges={badges}
        rows={phoneRows}
        moreOpen={drawerOpen}
        onMore={() => setDrawerOpen(!drawerOpen)}
      />
    ) : null;
  if (builder === "rail") {
    // The builder's outline and bar stand where the module panel and the top bar are.
    return (
      <div className="shell-frame flex h-[100dvh] overflow-hidden bg-[var(--ground)] text-[13px] text-[var(--ink)]">
        {width !== "phone" ? (
          <div className="flex h-full flex-none max-[719px]:hidden">
            <AppSidebar railOnly />
          </div>
        ) : null}
        <MobileNav />
        <GlobalCommandBar />
        <div className="flex min-w-0 flex-1 bg-[var(--surface)]">
          <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
            {pending ? null : refused ? <RoleRefusal /> : children}
          </main>
          <VanePanel />
          <LiveStream />
        </div>
      </div>
    );
  }
  return (
    <div className="shell-frame flex h-[100dvh] overflow-hidden bg-[var(--ground)] text-[13px] text-[var(--ink)]">
      {width !== "phone" ? (
        <div className="flex h-full flex-none max-[719px]:hidden">
          <AppSidebar />
        </div>
      ) : null}
      <MobileNav />
      {phoneBar}
      <GlobalCommandBar />
      {/* `?sheet=<kind>` over whatever page is open (00-foundations 5.7.1). */}
      <SheetHost />
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--surface)]">
        {/* Corelith support signed in as this member: who, how far, until when. */}
        <SignInAsBanner />
        <PageHeader />
        {/* The one purchase greeting (ST-buy), once for each thing bought. */}
        <PurchaseBanner />
        {/* Both live above the page and its panels: the trail has to survive the
            navigation it is recording, and the peek is drawn beside the page it
            was opened from (the details panel) or over it. */}
        <RecordTrailProvider>
          <RecordPeekProvider>
            <div className="flex min-h-0 min-w-0 flex-1">
              <main data-region="main" className="content-shell min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain [touch-action:pan-y] pb-[env(safe-area-inset-bottom)] max-[719px]:pb-[calc(56px+env(safe-area-inset-bottom))]">
                <OnboardingProvider>
                  {/* The air under the header for pages not yet on a frame.
                      Padding on `main` would move the scrollport edge every
                      sticky band pins to, so it is a wrapper instead; full-bleed
                      bands cancel it (`globals.css`). */}
                  <div className="pt-[var(--content-lede)]">
                    {pending ? null : refused ? <RoleRefusal /> : children}
                  </div>
                </OnboardingProvider>
              </main>
              <RecordPeekHost />
              {/* Vane sits beside the page, under the top bar, as the boards draw it. */}
              <VanePanel />
              <LiveStream />
            </div>
          </RecordPeekProvider>
        </RecordTrailProvider>
      </div>
    </div>
  );
}
