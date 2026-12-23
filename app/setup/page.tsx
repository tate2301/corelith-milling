import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import type { Vertical } from "@prisma/client";
import { PageChrome } from "@/components/layout/page-chrome";
import { StartWizard } from "@/components/setup/start-wizard";
import { ManagementShell } from "@/components/settings/management-shell";
import { authOptions } from "@/lib/auth";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { prisma } from "@/lib/prisma";
import { readSetup, SETUP_TRACKS, type SetupTrackId } from "@/lib/setup/tracks";

/**
 * The board's tracks mapped onto the platform's verticals
 * (`lib/platform/verticals.ts`), for reading the workspace's picks back.
 */
const TRACK_TO_VERTICAL: Record<SetupTrackId, Vertical> = {
  shop: "RETAIL",
  payroll: "PAYROLL",
  school: "SCHOOLS",
  gold: "GOLD",
  workshop: "WORKSHOP",
  sales: "CRM",
  general: "GENERAL",
};

/**
 * Setup hub (/setup, SU-Resume): the tracks the workspace runs, each as the
 * Home board draws it — "Finish setting up the shop · 4 of 7", its steps,
 * its first trade — with Continue on the first step that is not done. The
 * workspace has no verticals yet and the hub is Start (SU-Start): "What does
 * the business do?", the seven, and the plan.
 *
 * The reads are the records' (rule 05): nothing here is held on the screen,
 * and the hub answers "what is left?" the same way every time it opens.
 */
export default async function SetupPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  const user = session.user as { role?: string; companyId: string };
  if (!isOrgAdminRole(user.role)) redirect("/");

  const verticals = await prisma.companyVertical.findMany({
    where: { companyId: user.companyId },
    select: { vertical: true },
  });
  const running = new Set(verticals.map((row) => row.vertical.toLowerCase()));

  const company = await prisma.company.findUnique({
    where: { id: user.companyId },
    select: { name: true },
  });

  // A workspace that runs nothing yet is starting (SU-Start): the three steps
  // before any track. One that runs something sees its hub (SU-Home).
  if (running.size === 0) {
    // The plan rows every pick could leave, from the track definitions the
    // server reads (the wizard filters them to its own picks at step 3).
    const plan = SETUP_TRACKS.map((track) => ({
      id: track.id as string,
      label: track.label,
      steps: track.steps.length,
      minutes: track.steps.reduce((sum, step) => sum + step.minutes, 0),
    }));
    return <StartWizard workspaceName={company?.name ?? "Your workspace"} plan={plan} />;
  }

  const trackOrder = Object.keys(TRACK_TO_VERTICAL) as SetupTrackId[];
  const ids = running.size > 0 ? trackOrder.filter((id) => running.has(TRACK_TO_VERTICAL[id])) : trackOrder;
  const tracks = await readSetup(user.companyId, ids.length > 0 ? ids : undefined);

  return (
    <ManagementShell>
      <PageChrome title="Setup" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 py-6">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Setup</h1>
          <p className="text-sm text-muted-foreground">
            Setup ends at the first trade — the first sale, the first payslip, the first receipt. What
            is left for Home names itself here until it is done.
          </p>
        </header>
        <ul className="space-y-3">
          {tracks.map((track) => (
            <li
              key={track.id}
              className="rounded-lg border bg-[var(--surface)] p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold tracking-tight">
                  {track.done ? track.label : `Finish setting up ${track.label.toLowerCase()}`}
                </h2>
                <span className="font-mono text-sm text-muted-foreground">
                  {track.done
                    ? "Done"
                    : `${track.steps.filter((step) => step.done).length} of ${track.steps.length}`}
                  {" · "}
                  {track.minutes} min
                </span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{track.firstTrade}</p>
              {!track.done && track.next ? (
                <p className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-muted-foreground">
                    Next: <span className="font-medium text-foreground">{track.next.label}</span>
                    {track.next.blocked ? ` · ${track.next.blocked.reason}` : null}
                  </span>
                  <a
                    className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground"
                    href={`/setup/${track.id}?step=${track.next.id}`}
                  >
                    Continue
                  </a>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </ManagementShell>
  );
}