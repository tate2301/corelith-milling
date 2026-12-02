import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { SetupFrame } from "@/components/setup/setup-frame";
import { authOptions } from "@/lib/auth";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { prisma } from "@/lib/prisma";
import { readTrack, setupTrack } from "@/lib/setup/tracks";

/**
 * One track's setup (SU-Principles: The frame): the 56px bar with Save and
 * exit, the steps aside, the 720px column of the current step's fields, the
 * foot with Saved, Back, Skip for now and the primary. `?step=` resumes where
 * the owner left (rule 08: leaving is never lost); without it, the first step
 * that is not done opens.
 */
export default async function SetupTrackPage({
  params,
  searchParams,
}: {
  params: Promise<{ track: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  const user = session.user as { role?: string; companyId: string; name?: string | null };
  if (!isOrgAdminRole(user.role)) redirect("/");

  const { track: wanted } = await params;
  const { step } = await searchParams;
  const track = setupTrack(wanted);
  if (!track) notFound();

  const state = await readTrack(user.companyId, track);
  const company = await prisma.company.findUnique({
    where: { id: user.companyId },
    select: { name: true },
  });

  const stepId = Array.isArray(step) ? step[0] : step;

  return (
    <SetupFrame
      track={state}
      workspaceName={company?.name ?? "Your workspace"}
      initialStepId={stepId ?? null}
    >
      {/* The step's fields (rule 03): what the first trade needs, nothing
          else. Each step's form lands with its board. */}
      <p className="text-sm text-[var(--ink-2)]">
        {state.firstTrade} — what this step asks for, saved as you go.
      </p>
    </SetupFrame>
  );
}