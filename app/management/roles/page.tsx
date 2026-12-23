import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { PageChrome } from "@/components/layout/page-chrome";
import { ManagementShell } from "@/components/settings/management-shell";
import { authOptions } from "@/lib/auth";
import { canOpenFor } from "@/lib/nav/gate";
import { composeNav } from "@/lib/nav/compose";
import { resolveFeatureKeyForPath } from "@/lib/platform/gating/route-registry";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import { canRetailRoleDo, type RetailAction, type RetailResource } from "@/lib/retail/permission-matrix";
import { RETAIL_NAV_ITEMS } from "@/lib/retail/nav";
import { ROLE_COLUMNS, ROLE_SECTIONS, type MatrixLetter } from "@/lib/retail/roles-matrix";
import { getAllowedUserRolesForWorkspace, USER_ROLE_LABELS } from "@/lib/platform/vertical-roles";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The tree rows a right lights: the retail pages that ask it. A record page
 * inherits its list's grants, so a right draws its list and the records
 * under it — the rows drawn here are the list rows.
 */
function treeRowsFor(resource: RetailResource, action: RetailAction): string[] {
  return RETAIL_NAV_ITEMS.filter((item) => item.requires.some(([r, a]) => r === resource && a === action)).map(
    (item) => item.label,
  );
}

/**
 * Roles and rights (/management/roles, Mgmt-Users): what each right draws on
 * the tree, per role. The shop’s own roles read the roles board — the same
 * rows the Approvals sheet draws, each right naming its key and the tree
 * rows it lights, from the same grants the gate asks. The workspace's other
 * roles (a school’s, a mine’s) compose the tree and name the registry's
 * feature key for each drawn row.
 */
export default async function ManagementRolesPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  await searchParams;

  const user = session.user as {
    role?: string;
    enabledFeatures?: string[];
    workspaceProfile?: string;
  };
  if (!isOrgAdminRole(user.role)) redirect("/management");

  const enabledFeatures = user.enabledFeatures ?? [];
  const otherRoles = getAllowedUserRolesForWorkspace({
    workspaceProfile: user.workspaceProfile,
    enabledFeatures,
  }).filter((role) => !ROLE_COLUMNS.some((column) => column.roleKey === role));

  return (
    <ManagementShell>
      <PageChrome title="Roles and rights" />
      {/* The frame pads and scrolls the column; the page draws its map. */}
      <div className="mx-auto w-full max-w-5xl space-y-12">
        <section aria-labelledby="roles-shop" className="space-y-8">
          <h2 id="roles-shop" className="sr-only">
            The shop’s roles
          </h2>
          {ROLE_COLUMNS.filter((column) => column.key !== "SUPERUSER").map((column) => (
            <div key={column.key} className="space-y-3">
              <h3 className="text-base font-semibold tracking-tight">{column.label}</h3>
              <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                {ROLE_SECTIONS.map((section) => {
                  const rows = section.rows
                    .map((row) => {
                      const letters = (["C", "R", "U", "D"] as const).filter((letter) =>
                        (row.realise[letter as MatrixLetter] ?? []).some(
                          ([resource, action]) => canRetailRoleDo(column.roleKey, resource, action),
                        ),
                      );
                      const pairs = letters.flatMap(
                        (letter) => row.realise[letter as MatrixLetter] ?? [],
                      );
                      return { row, pairs: [...new Set(pairs)] };
                    })
                    .filter(({ pairs }) => pairs.length > 0);
                  if (rows.length === 0) return null;
                  return (
                    <div key={section.title} className="space-y-2">
                      <h4 className="text-sm font-semibold tracking-tight">{section.title}</h4>
                      <ul className="space-y-1">
                        {rows.map(({ row, pairs }) => (
                          <li key={row.label} className="text-sm">
                            {row.label}
                            {pairs.length > 0 ? (
                              <span className="ml-1">
                                <code className="font-mono text-sm text-muted-foreground">
                                  {pairs.map(([resource, action]) => `${resource}.${action}`).join(" · ")}
                                </code>
                                <span className="text-muted-foreground">
                                  {" — "}
                                  {treeRowsFor(pairs[0]![0], pairs[0]![1]).join(", ")}
                                </span>
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
        {otherRoles.length > 0 ? (
          <section aria-labelledby="roles-workspace" className="space-y-8">
            <h2 id="roles-workspace" className="sr-only">
              The workspace’s other roles
            </h2>
            {otherRoles.map((role) => {
              const groups = composeNav({ canOpen: canOpenFor({ role, enabledFeatures, workspaceProfile: user.workspaceProfile }) });
              return (
                <div key={role} className="space-y-3">
                  <h3 className="text-base font-semibold tracking-tight">{USER_ROLE_LABELS[role] ?? role}</h3>
                  <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                    {groups.map((group) => (
                      <div key={group.id} className="space-y-2">
                        <h4 className="text-sm font-semibold tracking-tight">
                          {group.items.length === 1 ? group.items[0]!.label : group.label}
                        </h4>
                        <ul className="space-y-1">
                          {group.items.map((node) => {
                            const path = node.href.split("?")[0] ?? node.href;
                            const key = resolveFeatureKeyForPath(path);
                            return (
                              <li key={node.id} className="text-sm">
                                {node.label}
                                {key ? (
                                  <code className="ml-1 font-mono text-sm text-muted-foreground">{key}</code>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        ) : null}
      </div>
    </ManagementShell>
  );
}
