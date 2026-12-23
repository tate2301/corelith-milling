"use client";

import "./record-frame.css";

import * as React from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useHydrated } from "@/hooks/use-hydrated";

import { PageChrome, type PageMenuItem, type PagePrimary } from "@/components/layout/page-chrome";
import { ConfirmDialog } from "@/components/workspace/confirm-dialog";
import { useToast } from "@/components/ui/use-toast";
import { ApiError, fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { binAsk } from "@/lib/retail/asks";
import { featureGrantHeld } from "@/lib/platform/feature-grants";
import { canRetailSessionDo } from "@/lib/retail/permission-matrix";
import type { Grant, RailEdit, RecordAction, RecordBanner, RecordKind } from "@/lib/retail/record-kinds/types";
import type { Ask } from "@/lib/workspace/ask";

import { BinBanner } from "./bin-banner";
import { ChartPanel } from "./chart-panel";
import { KindBanner } from "./kind-banner";
import { DetailsRail } from "./details-rail";
import { KpiStrip } from "./kpi-strip";
import { RecordActions } from "./record-header";
import { RecordStrip } from "./record-strip";
import { RecordTabs } from "./record-tabs";

function isExtensionGrant(grant: Grant): grant is [`ext:${string}`, string] {
  return grant[0].startsWith("ext:");
}

/**
 * RecordFrame (00-foundations 5.6): every record drawn from one kind.
 *
 * The header (back, title, reference, the action group with ⋯, the primary)
 * goes into the shell's page header; under it the bin banner when the record
 * is in the bin, the strip, and the body: KPIs, the chart, the tabs and their
 * table, and the details rail edited in place. What the viewer's role cannot
 * do is not drawn; every request is checked again on the server.
 *
 * `onEvent` receives the kind's `{ event }` actions, for the dialogs a page
 * owns (a shift's count and close); `children` renders them.
 */
export function RecordFrame<R>({
  kind,
  id,
  onEvent,
  extensionCan,
  children,
}: {
  kind: RecordKind<R>;
  id: string;
  onEvent?: (event: string, record: R) => void;
  /**
   * An extension's record answers its own grants (`["ext:milling", "intake.approve"]`)
   * from the person's groups in it. The server checks every request again.
   */
  extensionCan?: (grant: [`ext:${string}`, string]) => boolean;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: session } = useSession();
  const [asking, setAsking] = React.useState(false);
  // A `{ post }` action waiting on its ask.
  const [posting, setPosting] = React.useState<{ url: string; method?: "PATCH" | "DELETE"; body?: unknown; ask: Ask; done: string } | null>(null);
  const [range, setRange] = React.useState<string | null>(kind.chartRanges?.initial ?? null);

  const query = useQuery({ queryKey: kind.queryKey(id), queryFn: () => kind.load(id), enabled: Boolean(id) });
  // A reload restores the record from the device's cache before this hydrates;
  // the first paint stays the server's loading frame so the two agree.
  const hydrated = useHydrated();
  const record = hydrated ? query.data : undefined;

  const user = session?.user as { id?: string; role?: string; supportSessionId?: string | null; enabledFeatures?: string[] } | undefined;
  const can = React.useCallback(
    (grant: Grant) => {
      if (!user) return false;
      if (isExtensionGrant(grant)) return extensionCan ? extensionCan(grant) : false;
      const byFeature = featureGrantHeld(grant, user.enabledFeatures, user.role);
      if (byFeature !== null) return byFeature;
      return canRetailSessionDo({ user: { role: user.role, supportSessionId: user.supportSessionId } }, grant[0], grant[1]);
    },
    [user, extensionCan],
  );
  const allowed = React.useCallback(
    (action: RecordAction) => action.requires.length === 0 || action.requires.some((grant) => can(grant)),
    [can],
  );

  const refresh = React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: kind.queryKey(id) }),
      queryClient.invalidateQueries({ queryKey: ["record-activity"] }),
      queryClient.invalidateQueries({ queryKey: ["reports"] }),
      ...(kind.invalidates ?? []).map((key) => queryClient.invalidateQueries({ queryKey: key })),
    ]);
  }, [queryClient, kind, id]);

  // Post, then read the record again and say what happened.
  const post = React.useCallback(
    async (target: { url: string; method?: "POST" | "DELETE" | "PATCH"; body?: unknown; done: string }) => {
      try {
        await fetchJson(target.url, { method: target.method ?? "POST", body: JSON.stringify(target.body ?? {}) });
      } catch (error) {
        throw new Error(getApiErrorMessage(error));
      }
      await refresh();
      toast({ title: target.done, variant: "success" });
    },
    [refresh, toast],
  );

  // A copy the server logs: the tab opens on the click (so no popup blocker
  // takes it), the PDF lands in it once the POST answers, then Activity reads again.
  const print = React.useCallback(
    async (url: string) => {
      const tab = window.open("", "_blank");
      if (tab) tab.opener = null;
      const response = await fetch(url, { method: "POST" });
      if (!response.ok) {
        tab?.close();
        let message = "That did not work. Try again.";
        try {
          message = ((await response.json()) as { error?: string }).error ?? message;
        } catch {
          // Not JSON.
        }
        throw new Error(message);
      }
      const href = URL.createObjectURL(await response.blob());
      if (tab) tab.location.href = href;
      else window.location.assign(href);
      await refresh();
    },
    [refresh],
  );

  const run = React.useCallback(
    (action: RecordAction) => {
      if (!record) return;
      const target = action.do;
      if ("event" in target) onEvent?.(target.event, record);
      else if ("href" in target) router.push(target.href);
      else if ("sheet" in target) {
        const params = new URLSearchParams(searchParams.toString());
        params.set("sheet", target.sheet);
        if (target.id) params.set("id", target.id);
        for (const [key, value] of Object.entries(target.params ?? {})) params.set(key, value);
        router.push(`${pathname}?${params.toString()}`);
      } else if ("open" in target) window.open(target.open, "_blank", "noopener");
      else if ("print" in target)
        void print(target.print).catch((error: unknown) =>
          toast({ title: error instanceof Error ? error.message : "That did not work.", variant: "destructive" }),
        );
      else if ("download" in target) window.location.assign(target.download);
      else if ("confirm" in target) setAsking(true);
      else if ("post" in target) {
        if (target.post.ask) setPosting({ ...target.post, ask: target.post.ask });
        else
          void post(target.post).catch((error: unknown) =>
            toast({ title: error instanceof Error ? error.message : "That did not work.", variant: "destructive" }),
          );
      }
    },
    [record, onEvent, router, searchParams, pathname, post, print, toast],
  );

  const title = record ? kind.title(record) : "";
  const bin = record && kind.bin ? kind.bin.state(record) : null;
  const binned = Boolean(bin);

  const actions = record && !binned ? (kind.actions?.(record) ?? []).filter(allowed) : [];
  // A binned record keeps only its "Export as PDF" (5.6.3).
  const more = record ? (kind.more?.(record) ?? []).filter(allowed).filter((action) => !binned || action.key === "pdf") : [];
  const primaryAction = record && !binned ? (kind.primary?.(record) ?? null) : null;
  const primary: PagePrimary | null =
    primaryAction && allowed(primaryAction) ? { label: primaryAction.label, onClick: () => run(primaryAction) } : null;
  const canBin = Boolean(record && kind.bin && !binned && can(kind.bin.deleteRight) && (kind.bin.offer?.(record) ?? true));

  const saveField = React.useCallback(
    async (edit: RailEdit, value: unknown) => {
      if (!kind.endpoint) throw new Error("This record cannot be changed here.");
      try {
        await fetchJson(kind.endpoint(id), { method: "PATCH", body: JSON.stringify({ [edit.field]: value }) });
      } catch (error) {
        const details = error instanceof ApiError ? (error.details as { fieldErrors?: Record<string, string> } | undefined) : undefined;
        throw new Error(details?.fieldErrors?.[edit.field] ?? getApiErrorMessage(error));
      }
      await refresh();
    },
    [kind, id, refresh],
  );

  const moveToBin = async () => {
    if (!kind.bin) return;
    await fetchJson("/api/v2/retail/bin", { method: "POST", body: JSON.stringify({ kind: kind.bin.kind, id }) });
    await refresh();
  };

  const restore = async () => {
    if (!kind.bin) return;
    try {
      await fetchJson("/api/v2/retail/bin/restore", { method: "POST", body: JSON.stringify({ kind: kind.bin.kind, id }) });
    } catch (error) {
      throw new Error(getApiErrorMessage(error));
    }
    await refresh();
    toast({ title: "Restored. It is back in every list.", variant: "success" });
  };

  // On a phone the group, ⋯ and "Move to the bin" are one menu, under the
  // primary (5.6.2).
  const phoneMenu: PageMenuItem[] = [
    ...[...actions.slice(0, 3), ...more].map((action) => ({
      key: action.key,
      label: action.label,
      danger: action.tone === "bad",
      sub: action.sub,
      onSelect: () => run(action),
    })),
    ...(canBin
      ? [{ key: "bin", label: "Move to the bin", danger: true, sub: "Managers and owners only", onSelect: () => setAsking(true) }]
      : []),
  ];

  const chrome = (
    <PageChrome
      title={record ? title : ""}
      reference={record ? (kind.reference?.(record) ?? null) : null}
      backHref={kind.back.href}
      backLabel={kind.back.label}
      primary={primary}
      phoneMenu={phoneMenu}
    >
      {record ? (
        <RecordActions actions={actions} more={more} bin={canBin ? () => setAsking(true) : null} onAction={run} />
      ) : null}
    </PageChrome>
  );

  if (query.isPending || !hydrated) {
    return (
      <div className="cx-rf" aria-busy="true">
        {chrome}
        <span className="cx-rf-sr" role="status">
          Loading
        </span>
        <div className="cx-rf-strip" />
        <div className="cx-rf-body">
          <div className="cx-rf-main">
            <div className="cx-rf-skel" style={{ height: 82 }} />
            <div className="cx-rf-skel" style={{ height: 240 }} />
            <div className="cx-rf-skel" style={{ height: 200 }} />
          </div>
          <div className="cx-rf-rail">
            <div className="cx-rf-skel" style={{ height: 160 }} />
          </div>
        </div>
      </div>
    );
  }

  if (query.isError || !record) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    const refused = query.error instanceof ApiError && query.error.status === 403;
    return (
      <div className="cx-rf">
        {chrome}
        <div className="cx-rf-state" role={missing || refused ? undefined : "alert"}>
          <h2 className="cx-rf-state__title">
            {missing ? "There is nothing at this address" : refused ? "Your role cannot open this" : "This would not load"}
          </h2>
          <p style={{ margin: 0 }}>
            {missing
              ? `It may have been removed. ${kind.back.label} lists everything that is here.`
              : getApiErrorMessage(query.error)}
          </p>
          {missing || refused ? null : (
            <button type="button" className="cx-lf-btn" onClick={() => void query.refetch()}>
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  const banner: RecordBanner | null = kind.banner?.(record) ?? null;
  const chart = kind.chart?.(record, range) ?? null;
  const kpis = kind.kpis?.(record) ?? [];
  const canReadActivity = can(["retail.activity", "view"]);
  const tabs = kind.tabs.filter((tab) => !("requires" in tab) || !tab.requires || can(tab.requires));
  // A role that sees no figures, chart or tab (a cashier on a product) still
  // gets a main column that says so, not an empty one.
  const mainEmpty =
    kpis.length === 0 && !chart && !tabs.some((tab) => tab.key !== "activity" || canReadActivity);

  return (
    <div className={`cx-rf${binned ? " is-binned" : ""}`}>
      {chrome}
      {bin ? (
        <BinBanner state={bin} lead={kind.bin?.lead?.(record) ?? null} meanwhile={typeof kind.bin?.meanwhile === "function" ? kind.bin.meanwhile(record) : kind.bin?.meanwhile} viewerId={user?.id ?? null} canRestore={can(["retail.bin", "update"])} onRestore={restore} />
      ) : banner ? (
        <KindBanner banner={banner} canAct={banner.action ? can(banner.action.requires) : false} onAct={(action) => post({ url: action.post, method: action.method, body: action.body, done: action.done })} />
      ) : null}
      <RecordStrip
        title={title}
        steps={kind.steps?.(record) ?? []}
        chips={kind.chips?.(record) ?? []}
        figure={kind.figure?.(record) ?? null}
      />
      <div className="cx-rf-body" aria-hidden={binned || undefined}>
        <div className="cx-rf-main">
          <KpiStrip kpis={kpis} />
          {chart ? (
            <ChartPanel
              chart={chart}
              range={kind.chartRanges && range ? { options: kind.chartRanges.options, value: range, onChange: setRange } : null}
            />
          ) : null}
          {mainEmpty ? (
            <p className="cx-rf-empty">Your role sees only this record&rsquo;s details.</p>
          ) : (
            <RecordTabs
              tabs={tabs}
              record={record}
              recordId={id}
              type={kind.type}
              canReadActivity={canReadActivity}
              actionFor={(key) => {
                const action = [...actions, ...more].find((candidate) => candidate.key === key);
                return action ? () => run(action) : null;
              }}
            />
          )}
        </div>
        <DetailsRail
          top={kind.railTop?.(record) ?? null}
          groups={kind.rail(record)}
          can={can}
          locked={binned}
          onSave={saveField}
        />
      </div>
      {kind.bin ? (
        <ConfirmDialog ask={binAsk({ title })} open={asking} onOpenChange={setAsking} onConfirm={moveToBin} />
      ) : null}
      {posting ? (
        <ConfirmDialog
          ask={posting.ask}
          open
          onOpenChange={(open) => {
            if (!open) setPosting(null);
          }}
          onConfirm={async (value) => {
            const field = posting.ask.field;
            await post(field ? { ...posting, body: { ...((posting.body as object | undefined) ?? {}), [field.key]: value } } : posting);
            setPosting(null);
          }}
        />
      ) : null}
      {children}
    </div>
  );
}
