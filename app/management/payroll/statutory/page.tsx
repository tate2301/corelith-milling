"use client";

import { OwnsChrome } from "@/components/management/ui";
import { StatutoryTablesContent } from "@/components/payroll/statutory/statutory-tables-content";
import { ManagementShell } from "@/components/settings/management-shell";

export default function ManagementStatutoryTablesPage() {
  return (
    <ManagementShell>
      <OwnsChrome>
        <StatutoryTablesContent embedded />
      </OwnsChrome>
    </ManagementShell>
  );
}
