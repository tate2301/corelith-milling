import Link from "next/link";

import type { ManagementGroup } from "@/lib/nav/management";

/**
 * Sections (SE-home): the workspace's own settings groups, role-narrowed by
 * the same gates the tree asks — a section with no visible row does not draw.
 * Each group is a section of its own rows, anchored on the section rail.
 */
export function Sections({ groups }: { groups: ManagementGroup[] }) {
  return (
    <section aria-labelledby="management-sections" className="space-y-4">
      <h2 id="management-sections" className="text-base font-semibold tracking-tight">
        Sections
      </h2>
      <div className="grid gap-6 sm:grid-cols-2">
        {groups.map((group) => (
          <div key={group.id} id={`management-section-${group.id}`} className="space-y-2">
            <h3 className="text-sm font-semibold tracking-tight">{group.label}</h3>
            <ul className="space-y-1">
              {group.items.map((item) => (
                <li key={item.id}>
                  <Link
                    className="text-sm underline-offset-2 hover:underline"
                    href={item.href}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
