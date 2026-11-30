"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { fetchCrmFieldDefinitions, type CrmFieldDefinitionRecord } from "@/lib/crm/crm-v2";

import { DocumentList } from "@/components/crm/documents/document-list";
import { formatMoney, type LeadDocument } from "@/components/crm/documents/document-types";
import type { SupplierProfileItem } from "@/lib/books/crm-document-bridge";
import { RecordStory } from "@/components/crm/records/record-story";
import { buildStory } from "@/lib/crm/story";
import type { LeadActivity } from "@/components/crm/lead-detail/lead-types";

import { customFieldAttributes } from "@/components/records/custom-field-attributes";
import { CustomFieldDisplay } from "./custom-field-display";
import { RecordMark } from "@/components/records/record-mark";
import {
  automationTab,
  historyTab,
  moneyTab,
  paperworkTab,
  tasksTab,
  useRecordComments,
} from "./record-tabs";
import { RecordAttributes } from "@/components/records/record-attributes";
import { RelationAttribute } from "@/components/crm/records/relation-attribute";
import { useAttributeEditor } from "@/components/records/use-attribute-editor";
import { EntityLink } from "@/components/records/entity-link";
import { ciNavIcon } from "@/components/books/icons/nav-icon";
import { ci_users } from "@/components/books/icons/glyphs";
import {
  AddressBook,
  Buildings,
  Building2,
  ChatCircle,
  Clock,
  Funnel,
  Mail,
  Phone,
  Plus,
  Work,
  UserRound,
} from "@/lib/icons";
import { daysSince, resolveNextStep } from "@/lib/crm/tones";
import { CONTACT_ACTIVITY_KIND } from "@/components/crm/records/event-kind";
import { NextStepCard } from "./next-step-card";

import { RailSection, RecordPageShell, RecordRelated } from "@/components/records/record-page-shell";
import { ConversationComposer } from "@/components/crm/collaboration/conversation-composer";
import { DealFormSheet } from "./deal-form-sheet";
import { PersonFormSheet } from "./person-form-sheet";
import { MergeDialog } from "./merge-dialog";

import { RecordGroupsControl } from "@/components/crm/registers/record-groups-control";
import { useListHref } from "@/components/crm/registers/list-href";
import { VaneRecordSection } from "@/components/vane/vane-record-section";
import { Person } from "@/components/core";

const ROLE_LABELS: Record<string, string> = {
  PRIMARY: "Primary contact",
  DECISION_MAKER: "Decision-maker",
  FINANCE: "Finance",
  SITE: "Site contact",
  TECHNICAL: "Technical",
  INFLUENCER: "Influencer",
  REFERRER: "Referrer",
};

const CONTACT_TYPE_LABELS: Record<string, string> = {
  CUSTOMER: "Customer",
  DECISION_MAKER: "Decision-maker",
  SITE_CONTACT: "Site contact",
  FINANCE_CONTACT: "Finance contact",
  SUPPLIER_CONTACT: "Supplier",
  REFERRAL_PARTNER: "Referral partner",
  OTHER: "Other",
};

const CHANNEL_LABELS: Record<string, string> = {
  PHONE: "Phone",
  EMAIL: "Email",
  WHATSAPP: "WhatsApp",
  SMS: "SMS",
  IN_PERSON: "In person",
};

type PersonDetail = {
  id: string;
  avatarUrl: string | null;
  emoji: string | null;
  personNo: string;
  fullName: string;
  firstName: string;
  lastName: string | null;
  jobTitle: string | null;
  addressLine: string | null;
  city: string | null;
  notes: string | null;
  email: string | null;
  phone: string | null;
  contactType: string;
  preferredChannel: string | null;
  customFields: Record<string, unknown> | null;
  client: { id: string; name: string } | null;
  assignedTo: { id: string; name: string | null; image?: string | null } | null;
  companyLinks: Array<{
    id: string;
    jobTitle: string | null;
    isPrimary: boolean;
    client: { id: string; name: string };
  }>;
  dealContacts: Array<{
    id: string;
    role: string;
    deal: {
      id: string;
      title: string;
      value: number | null;
      currency: string;
      stage: { id: string; name: string };
    };
  }>;
  activities: LeadActivity[];
  documents?: LeadDocument[];
  supplierItems?: SupplierProfileItem[];
  /** Present only when this person was merged away. */
  redirectTo?: string;
};

export function PersonDetailPage({ personId }: { personId: string }) {
  const router = useRouter();
  const { data: session } = useSession();
  const listHref = useListHref("PERSON");
  const [mergeOpen, setMergeOpen] = useState(false);
  // `editOpen` had no way of ever becoming true: the sheet was mounted and the
  // state was declared, but no action set it, so a person's edit form was
  // unreachable. It is in the overflow menu now, beside Merge.
  const [editOpen, setEditOpen] = useState(false);
  const [dealOpen, setDealOpen] = useState(false);
  const [tab, setTab] = useState("timeline");

  const personQuery = useQuery({
    queryKey: ["crm", "person", personId],
    queryFn: () => fetchJson<PersonDetail>(`/api/v2/crm/people/${personId}`),
  });
  const teamQuery = useQuery({
    queryKey: ["crm", "team"],
    queryFn: () => fetchJson<{ data: Array<{ id: string; name: string | null }> }>(
      "/api/v2/crm/team",
    ),
  });
  const ownerOptions = (teamQuery.data?.data ?? []).map((member) => ({
    value: member.id,
    label: member.name ?? "Unnamed",
  }));
  const fieldsQuery = useQuery({
    queryKey: ["crm", "field-definitions", "PERSON"],
    queryFn: () => fetchCrmFieldDefinitions("PERSON"),
  });
  const edit = useAttributeEditor({
    path: `/api/v2/crm/people/${personId}`,
    invalidate: [["crm", "person", personId], ["crm", "people"]],
  });

  const definitions: CrmFieldDefinitionRecord[] = fieldsQuery.data?.data ?? [];
  const comments = useRecordComments({ kind: "person", id: personId });
  const person = personQuery.data;

  if (personQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20 w-full" />
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-96 lg:col-span-2" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  if (personQuery.error || !person) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Person not found</AlertTitle>
        <AlertDescription>
          {personQuery.error ? getApiErrorMessage(personQuery.error) : "It may have been deleted."}
        </AlertDescription>
      </Alert>
    );
  }

  // This record was merged into another one, so its old id still answers.
  // Send the reader to the survivor rather than showing a dead duplicate.
  if (person.redirectTo) {
    router.replace(`/crm/people/${person.redirectTo}`);
    return (
      <div className="space-y-4">
        <Skeleton className="h-20 w-full" />
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-96 lg:col-span-2" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  const subtitle = (
    <>
      {person.jobTitle ? <>{person.jobTitle} · </> : null}
      {person.client ? (
        <>
          <EntityLink href={`/crm/companies/${person.client.id}`} muted>
            {person.client.name}
          </EntityLink>
          {" · "}
        </>
      ) : null}
      <EntityLink
        href={person.assignedTo ? `/crm/reps/${person.assignedTo.id}` : null}
        muted
      >
        {person.assignedTo ? <Person name={person.assignedTo.name ?? "Unnamed"} src={person.assignedTo.image} /> : "Unassigned"}
      </EntityLink>
    </>
  );

  // When anybody last actually spoke to them, rather than when the record was
  // last touched: a stage change is not contact.
  const lastContactAt =
    person.activities.find((activity) => activity.type in CONTACT_ACTIVITY_KIND)?.occurredAt ??
    null;

  /**
   * A person's next step is contact — there is no pipeline on this record.
   *
   * Which kind of contact follows what they have said they prefer, and failing
   * that what we actually hold for them: offering "Log a call" for somebody
   * with no phone number is a button that ends in a search.
   */
  const nextStep = resolveNextStep({
    kind: "person",
    daysSinceContact: daysSince(lastContactAt),
    prefersEmail:
      person.preferredChannel === "EMAIL" || (!person.phone && Boolean(person.email)),
  });

  const takeNextStep = () => {
    if (nextStep?.action === "email" && person.email) {
      window.location.href = `mailto:${person.email}`;
      return;
    }
    // The conversation composer is where a call gets written up, and it is on
    // the timeline.
    setTab("timeline");
  };

  /**
   * The rail.
   *
   * Its other two sections are conditional — a second company, and the
   * administrator's own fields — and most people have neither, which is why
   * this list used to be allowed to come out empty and hand the shell
   * `undefined` rather than an "Overview" tab of four hundred blank pixels.
   * The next step is unconditional, so there is now always something to land
   * on.
   */
  const railSections = [
    nextStep ? (
      <RailSection key="next" title="Up next">
        <NextStepCard step={nextStep} onAct={takeNextStep} />
      </RailSection>
    ) : null,
    person.companyLinks.length > 1 ? (
      <RailSection key="companies" title="Companies">
        <ul className="crm-bk-related-list">
          {person.companyLinks.map((link) => (
            <li key={link.id}>
              <Link
                href={`/crm/companies/${link.client.id}`}
                className="crm-bk-related-link"
              >
                <span className="truncate">{link.client.name}</span>
                {link.jobTitle ? (
                  <span className="n">{link.jobTitle}</span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </RailSection>
    ) : null,
    definitions.length > 0 ? (
      <CustomFieldDisplay key="custom" definitions={definitions} values={person.customFields} />
    ) : null,
    <VaneRecordSection key="vane" type="CrmPerson" id={personId} noun="person" />,
  ].filter(Boolean);

  const rail = railSections.length > 0 ? <>{railSections}</> : undefined;

  return (
    <>
    <RecordPageShell
      icon={ciNavIcon(ci_users)}
      // Which groups it is in, from the record itself.
      toolbar={<RecordGroupsControl entity="PERSON" recordId={person.id} />}
      backHref={listHref}
      backLabel="People"
      primaryAction={
        // The same verb as a company, because a person is who you sell
        // through — and the deal opens already attached to whichever company
        // they belong to, which is the whole reason to start it from here.
        <Button size="sm" className="gap-1.5" onClick={() => setDealOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          New deal
        </Button>
      }
      actions={[
        { label: "Edit", onSelect: () => setEditOpen(true) },
        { label: "Merge a duplicate", onSelect: () => setMergeOpen(true) },
      ]}
      leading={
        <RecordMark
          kind="person"
          name={person.fullName}
          emoji={person.emoji}
          avatarUrl={person.avatarUrl}
          size="md"
        />
      }
      title={person.fullName}
      // `fullName` is derived; the columns are first and last. A typed name
      // splits on the final space, so "Tendai" sets a first name and clears
      // nothing, and "Tendai N Mhlanga" keeps the middle with the first.
      onTitleCommit={(next) => {
        const cut = next.trim().lastIndexOf(" ");
        edit.save.mutate(
          cut === -1
            ? { firstName: next.trim(), lastName: "" }
            : { firstName: next.trim().slice(0, cut), lastName: next.trim().slice(cut + 1) },
        );
      }}
      reference={person.personNo}
      subtitle={subtitle}
      kpis={[
        {
          label: "Deals involved",
          value: String(person.dealContacts.length),
          sub:
            person.dealContacts.length > 0
              ? formatMoney(
                  person.dealContacts.reduce((s, c) => s + (c.deal.value ?? 0), 0),
                  person.dealContacts[0]?.deal.currency ?? "USD",
                )
              : "No deals linked",
        },
        {
          label: "Preferred channel",
          value: person.preferredChannel ? (CHANNEL_LABELS[person.preferredChannel] ?? person.preferredChannel) : "Phone / WhatsApp",
          sub: person.phone ?? person.email ?? "No contact details",
        },
        {
          label: "Companies",
          value: String(Math.max(person.companyLinks.length, person.client ? 1 : 0)),
          sub: person.client?.name ?? "Independent contact",
        },
        {
          label: "Touchpoints",
          value: String(person.activities.length),
          sub: lastContactAt ? `${daysSince(lastContactAt) ?? 0}d since last contact` : "No contact logged",
        },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      related={
        <RecordRelated
          items={
            person.client
              ? [
                  {
                    href: `/crm/companies/${person.client.id}`,
                    label: person.client.name,
                    dot: "bg-[var(--brand)]",
                  },
                ]
              : []
          }
        />
      }
      attributes={
        <RecordAttributes
          attributes={[
            {
              id: "email",
              label: "Email",
              icon: Mail,
              placeholder: "Not recorded",
              ...edit.text("email", person.email),
            },
            {
              id: "phone",
              label: "Phone",
              icon: Phone,
              placeholder: "Not recorded",
              // Monospaced, so the digits line up against the numbers in the
              // rows above and below and can be read a group at a time.
              mono: true,
              ...edit.text("phone", person.phone),
            },
            {
              id: "company",
              label: "Company",
              icon: Building2,
              // The same blue a company wears in the table beside this one.
              // Left off when there is nothing linked, so the picker's own
              // placeholder stays the quiet grey a placeholder should be.
              tone: person.client ? "link" : undefined,
              display: (
                <RelationAttribute
                  value={person.client?.name ?? null}
                  href={person.client ? `/crm/companies/${person.client.id}` : null}
                  types={["COMPANY"]}
                  placeholder="No company"
                  searchPlaceholder="Search companies"
                  onPick={(record) => edit.save.mutate({ clientId: record.id })}
                  onClear={() => edit.save.mutate({ clientId: null })}
                />
              ),
            },
            {
              id: "owner",
              label: "Owner",
              icon: UserRound,
              placeholder: "Unassigned",
              // Red when nobody owns it. A contact that is nobody's job is a
              // contact nobody rings, and it was reading as faint grey — the
              // same ink as a field nobody has filled in because nobody needed
              // to.
              tone: person.assignedTo ? "strong" : "alert",
              // A choice, not a label: who owns a record is the property that
              // changes most and was the one you could not change from here.
              ...edit.choice(
                "assignedToId",
                person.assignedTo?.id ?? null,
                ownerOptions,
                "Leave unassigned",
              ),
            },
            {
              id: "contactType",
              label: "Contact type",
              icon: AddressBook,
              // Straight off the enum, so a type added to the schema shows up
              // here without a second list to remember to update.
              ...edit.choice(
                "contactType",
                person.contactType,
                Object.entries(CONTACT_TYPE_LABELS).map(([value, label]) => ({ value, label })),
              ),
            },
            {
              id: "role",
              label: "Job title",
              icon: Work,
              placeholder: "Not recorded",
              ...edit.text("jobTitle", person.jobTitle),
            },
            {
              id: "prefers",
              label: "Prefers",
              icon: ChatCircle,
              placeholder: "No preference",
              ...edit.choice(
                "preferredChannel",
                person.preferredChannel,
                Object.entries(CHANNEL_LABELS).map(([value, label]) => ({ value, label })),
                "No preference",
              ),
            },
            {
              id: "city",
              label: "City",
              icon: Buildings,
              placeholder: "Not recorded",
              ...edit.text("city", person.city),
            },
            ...customFieldAttributes({
              definitions,
              values: person.customFields,
              onCommit: (key, value) =>
                edit.save.mutate({ customFields: { [key]: value } }),
            }),
          ]}
        />
      }
      tabs={[
        {
          value: "timeline",
          label: "Conversation",
          icon: Clock,
          content: (
            <div className="space-y-4">
              <ConversationComposer target={{ kind: "person", id: personId }} />
              <RecordStory
                events={buildStory({
                  activities: person.activities,
                  documents: person.documents,
                  comments,
                  createdLabel: "Person added",
                })}
              />
            </div>
          ),
        },
        {
          value: "deals",
          label: "Deals",
          icon: Funnel,
          count: person.dealContacts.length,
          content: (
            <div className="space-y-3">
              <div className="bk-bleed">
                <table className="table" aria-label="Deals this person is on">
                  <thead>
                    <tr>
                      <th>Deal</th>
                      <th>Role</th>
                      <th>Stage</th>
                      <th className="num">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {person.dealContacts.map((contact) => (
                      <tr key={contact.id}>
                        <td>
                          <EntityLink
                            href={`/crm/deals/${contact.deal.id}`}
                            className="ref font-medium hover:underline"
                          >
                            {contact.deal.title}
                          </EntityLink>
                        </td>
                        <td className="muted">{ROLE_LABELS[contact.role] ?? contact.role}</td>
                        <td className="muted">{contact.deal.stage.name}</td>
                        <td className="num">
                          {contact.deal.value !== null
                            ? formatMoney(contact.deal.value, contact.deal.currency)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                    {person.dealContacts.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="muted py-4 text-center">
                          This person isn&apos;t on any deals yet.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          ),
        },
        tasksTab({ ref: { kind: "person", id: personId }, currentUserId: session?.user?.id }),
        moneyTab({
          documentCount: (person.documents?.length ?? 0) + (person.supplierItems?.length ?? 0),
          documents: (
            <DocumentList
              basePath={
                person.client ? `/api/books/crm/${person.client.id}` : `/api/books/crm/${personId}`
              }
              currency={person.dealContacts[0]?.deal.currency ?? "USD"}
              documents={person.documents ?? []}
              supplierItems={person.supplierItems ?? []}
              canCreate={Boolean(person.client)}
            />
          ),
        }),
        paperworkTab({ ref: { kind: "person", id: personId } }),
        automationTab({ ref: { kind: "person", id: personId } }),
        historyTab({
          ref: { kind: "person", id: personId },
          activities: person.activities,
        }),
      ]}
      rail={rail}
    />

    <PersonFormSheet
      open={editOpen}
      onOpenChange={setEditOpen}
      record={{
        id: person.id,
        emoji: person.emoji ?? "",
        avatarUrl: person.avatarUrl ?? "",
        firstName: person.firstName,
        lastName: person.lastName ?? "",
        jobTitle: person.jobTitle ?? "",
        email: person.email ?? "",
        phone: person.phone ?? "",
        contactType: person.contactType,
        addressLine: person.addressLine ?? "",
        city: person.city ?? "",
        notes: person.notes ?? "",
        clientId: person.client?.id ?? "",
        assignedToId: person.assignedTo?.id ?? "",
      }}
      onSaved={() => personQuery.refetch()}
    />

    <MergeDialog
      entity="PERSON"
      survivorId={personId}
      survivorLabel={person.fullName}
      open={mergeOpen}
      onOpenChange={setMergeOpen}
    />

    <DealFormSheet
      open={dealOpen}
      onOpenChange={setDealOpen}
      defaultClientId={person.client?.id}
      onCreated={() => personQuery.refetch()}
    />
    </>
  );
}
