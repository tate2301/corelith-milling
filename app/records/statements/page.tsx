import { redirect } from "next/navigation";

/**
 * Statements (/records/statements, TR-destinations): the destination's
 * Statements view. A customer's statement of account is Books' — the view's
 * own page serves there, and the old address stays as an alias.
 */
export default function RecordsStatementsPage() {
  redirect("/books/customers");
}
