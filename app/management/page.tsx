import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { PageChrome } from "@/components/layout/page-chrome";
import { authOptions } from "@/lib/auth";
import { canOpenFor } from "@/lib/nav/gate";
import { composeManagement } from "@/lib/nav/management";
import { getVisibleSettingsNavEntries } from "@/lib/settings/management-nav";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Management (/management, TR-destinations): the gear's own address — no
 * longer a fall-through to master data. The surface the SE boards draw is
 * phase 14's; until it lands this serves the destination's spine, the same
 * role-narrowed sections the tree composes, so every address the gear offers
 * answers with a page.
 */
export default async function ManagementPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  await searchParams;

  const user = session.user as {
    role?: string;
    enabledFeatures?: string[];
    workspaceProfile?: string;
  };
  const who = { role: user.role, enabledFeatures: user.enabledFeatures, workspaceProfile: user.workspaceProfile };
  const settings = new Set(getVisibleSettingsNavEntries(who).map((entry) => entry.id));
  const groups = composeManagement({ settings, canOpen: canOpenFor(who) });

  return (
    <>
      <PageChrome title="Management" />
      <section className="mx-auto w-full max-w-5xl space-y-6 p-6">
        {groups.map((group) => (
          <div key={group.id} className="space-y-2">
            <h2 className="text-sm font-semibold tracking-tight">{group.label}</h2>
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map((item) => (
                <li key={item.id}>
                  <a className="text-sm underline underline-offset-2" href={item.href}>
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </>
  );
}
