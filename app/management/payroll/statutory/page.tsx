"use client";

import { StatutoryTablesContent } from "@/components/payroll/statutory/statutory-tables-content";
import { ManagementShell } from "@/components/settings/management-shell";

export default function ManagementStatutoryTablesPage() {
  return (
    <ManagementShell title="Statutory tables">
      <StatutoryTablesContent embedded />
    </ManagementShell>
  );
}
