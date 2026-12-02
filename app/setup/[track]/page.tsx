import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { SetupFrame } from "@/components/setup/setup-frame";
import { StepScreen } from "@/components/setup/step-screen";
import { authOptions } from "@/lib/auth";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { prisma } from "@/lib/prisma";
import { readTrack, setupTrack, type SetupStep } from "@/lib/setup/tracks";

/**
 * One track's setup (SU-Principles: The frame): the 56px bar with Save and
 * exit, the steps aside, the 720px column of the current step's fields, the
 * foot with Saved, Back, Skip for now and the primary. `?step=` resumes where
 * the owner left (rule 08: leaving is never lost); without it, the first step
 * that is not done opens.
 *
 * Rule 03: the step asks only what the first trade needs. The quick forms are
 * the fields the code can store today; the deep ones link to their own
 * surfaces — the routes the boards' own Route column names.
 */

/** The shop track's first two steps read their state back (SU-Retail-1/2). */
async function shopTypeScreen(companyId: string) {
  const profile = await prisma.retailShopProfile.findUnique({
    where: { companyId },
    select: { businessType: true },
  });
  const chosen =
    profile?.businessType === "LIQUOR" ? "BOTTLE_STORE" : profile ? "GENERAL_DEALER" : null;
  return <StepScreen screen={{ kind: "shop-type", chosen }} />;
}

async function yourShopScreen(companyId: string) {
  const site = await prisma.site.findFirst({
    where: { companyId },
    orderBy: { createdAt: "asc" },
    select: { name: true, location: true },
  });
  return (
    <StepScreen screen={{ kind: "your-shop", name: site?.name ?? "", town: site?.location ?? "" }} />
  );
}

/** The steps whose forms live on their own surfaces (the boards' Route column). */
const STEP_LINKS: Record<string, { label: string; href: string; words: string }> = {
  products: {
    label: "Add your products",
    href: "/retail/products",
    words: "The catalogue, prices and imports live on their own page.",
  },
  tills: {
    label: "Pair a till",
    href: "/retail/manage/tills",
    words: "A till pairs itself from its own screen.",
  },
  staff: {
    label: "Set PINs",
    href: "/retail/manage/people",
    words: "Staff and their till PINs live on their own page.",
  },
  "test-sale": {
    label: "Open the till",
    href: "/retail",
    words:
      "A test sale says it is a test, prints as one and never reaches the books or the fiscal device (rule 06).",
  },
};

export default async function SetupTrackPage({
  params,
  searchParams,
}: {
  params: Promise<{ track: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  const user = session.user as { role?: string; companyId: string };
  if (!isOrgAdminRole(user.role)) redirect("/");

  const { track: wanted } = await params;
  const { step: stepParam } = await searchParams;
  const track = setupTrack(wanted);
  if (!track) notFound();

  const companyId = user.companyId;
  const state = await readTrack(companyId, track);
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true },
  });

  const stepId = Array.isArray(stepParam) ? stepParam[0] : stepParam;
  const step: SetupStep =
    track.steps.find((candidate) => candidate.id === stepId) ??
    track.steps[track.steps.findIndex((candidate) => !state.steps.find((s) => s.id === candidate.id)?.done)] ??
    track.steps[track.steps.length - 1]!;

  const screen =
    track.id === "shop" && step.id === "shop-type" ? (
      await shopTypeScreen(companyId)
    ) : track.id === "shop" && step.id === "your-shop" ? (
      await yourShopScreen(companyId)
    ) : STEP_LINKS[step.id] ? (
      <StepScreen screen={{ kind: "link", ...STEP_LINKS[step.id]! }} />
    ) : (
      <StepScreen
        screen={{
          kind: "link",
          label: "Open the work",
          href: "/",
          words: `${state.firstTrade}. The work's own screens carry it from here.`,
        }}
      />
    );

  return (
    <SetupFrame
      track={state}
      workspaceName={company?.name ?? "Your workspace"}
      initialStepId={step.id}
    >
      {screen}
    </SetupFrame>
  );
}