"use client";

import type { PagePrimary } from "@/components/layout/page-chrome";
import { ButtonLink } from "@/components/core";
import { ModuleShell } from "@/components/shared/module-shell";
import {
  PEOPLE_CATEGORIES,
  PEOPLE_TABS,
  type PeopleTab,
} from "@/lib/people/tab-config";

export function PeopleShell({
  activeTab,
  actions,
  primary,
  children,
  title,
}: {
  activeTab?: PeopleTab;
  actions?: React.ReactNode;
  primary?: PagePrimary;
  children: React.ReactNode;
  title?: string;
}) {
  const mergedActions = (
    <div className="flex items-center gap-2">
      {actions}
      <ButtonLink
        variant="quiet"
        size="sm"
        icon="gear"
        href="/management/hr/leave"
        label="HR settings"
      />
    </div>
  );

  return (
    <ModuleShell
      navSectionId="people"
      categories={PEOPLE_CATEGORIES}
      tabs={PEOPLE_TABS}
      activeTab={activeTab}
      railLabel="People"
      actions={mergedActions}
      primary={primary}
      title={title}
    >
      {children}
    </ModuleShell>
  );
}
