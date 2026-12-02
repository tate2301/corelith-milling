import { redirect } from "next/navigation";

/**
 * Alumni (/schools/students/alumni, TR-destinations): the Students
 * destination's Alumni view. The alumni directory serves it — the old
 * address stays as an alias.
 */
export default function SchoolsStudentsAlumniPage() {
  redirect("/schools/alumni");
}