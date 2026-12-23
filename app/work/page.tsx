import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { WorkList } from "@/components/work/work-list";
import { authOptions } from "@/lib/auth";
import { myWork, workTabFrom } from "@/lib/work/my-work";
import { prisma } from "@/lib/prisma";

/**
 * My work (/work): the one list of what needs this person — tasks, approvals,
 * daily reports and Vane's exceptions (WK-mywork; TR-destinations, "Always").
 *
 * Signed-in is the only gate on the route: every source inside keeps the gate
 * it already has (the waiting list's permission matrix, Vane's audiences, the
 * person's own rows), so the page never shows a thing the person may not act
 * on — it just puts what they may act on, on one screen.
 */
export default async function WorkPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");

  const user = session.user as { id: string; companyId: string; role?: string | null };
  const params = await searchParams;
  const tab = workTabFrom(params);

  const view = await myWork(
    prisma,
    {
      companyId: user.companyId,
      userId: user.id,
      role: user.role,
      session: { user: { role: user.role } },
      now: new Date(),
    },
    tab,
  );

  return <WorkList view={view} />;
}