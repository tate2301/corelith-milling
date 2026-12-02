import { redirect } from "next/navigation";

/**
 * Contacts (/records/contacts, TR-destinations): the destination's Contacts
 * view. The directory of contact people is the CRM's — the view's own page
 * serves there, and the old address stays as an alias.
 */
export default function RecordsContactsPage() {
  redirect("/crm/people");
}
