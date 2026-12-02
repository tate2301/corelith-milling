import { redirect } from "next/navigation";

/**
 * Conduct (/schools/students/conduct, TR-destinations): the Students
 * destination's Conduct view. The behaviour log serves it — the old address
 * stays as an alias.
 */
export default function SchoolsStudentsConductPage() {
  redirect("/schools/conduct");
}