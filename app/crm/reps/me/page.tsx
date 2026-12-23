import { redirect } from "next/navigation";

/**
 * My performance (/crm/reps/me, TR-destinations): the Performance
 * destination's Me view — the team page scoped to this person, which is
 * where the view's own page serves it.
 */
export default function CrmRepsMePage() {
  redirect("/crm/reps?owner=me");
}