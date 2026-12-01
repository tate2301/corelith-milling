import { redirect } from "next/navigation";

import { movedTo } from "@/lib/books/moved";

/**
 * My work (/work): canonical address for tasks, approvals, and daily reports.
 *
 * Local views: Inbox, Tasks, Approvals, Reminders, Daily reports.
 * In Phase 1, forwards to existing handlers with query parameters preserved.
 */
export default async function WorkIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const view = Array.isArray(params.view) ? params.view[0] : params.view;
  const tab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const targetView = view || tab;

  if (targetView === "daily-reports") {
    redirect(movedTo("/crm/daily-reports", params));
  }
  if (targetView === "approvals") {
    redirect(movedTo("/people/approvals", params));
  }
  redirect(movedTo("/crm/tasks", params));
}
