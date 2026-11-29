"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/ui/status-chip";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { fetchCrmFieldDefinitions, type CrmFieldDefinitionRecord } from "@/lib/crm/crm-v2";
import { ciNavIcon } from "@/components/books/icons/nav-icon";
import { ci_building } from "@/components/books/icons/glyphs";
import {
  Buildings,
  Clock,
  ExternalLink,
  Factory,
  FileText,
  Funnel,
  Globe,
  Mail,
  MapPin,
  Phone,
  Plus,
  Receipt,
  UserRound,
  Users,
} from "@/lib/icons";
import { daysSince, resolveNextStep } from "@/lib/crm/tones";
import type { CanonicalUiStatus } from "@/lib/ui/status-map";

import { DocumentList } from "@/components/crm/documents/document-list";
import { formatMoney, type LeadDocument } from "@/components/crm/documents/document-types";
import type { SupplierProfileItem } from "@/lib/books/crm-document-bridge";
import { RecordStory } from "@/components/crm/records/record-story";
import { buildStory } from "@/lib/crm/story";
import type { LeadActivity } from "@/components/crm/lead-detail/lead-types";

import { customFieldAttributes } from "@/components/records/custom-field-attributes";
import { CustomFieldDisplay } from "./custom-field-display";
import { RecordMark } from "@/components/records/record-mark";
import { ConversationComposer } from "@/components/crm/collaboration/conversation-composer";
import { CompanyPeopleTab } from "./company-people-tab";
import {
  automationTab,
  historyTab,
  moneyTab,
  paperworkTab,
  tasksTab,
  useRecordComments,
} from "./record-tabs";
import { RecordAttributes } from "@/components/records/record-attributes";
import { NextStepCard } from "./next-step-card";
import { CONTACT_ACTIVITY_KIND } from "@/components/crm/records/event-kind";
import { useAttributeEditor } from "@/components/records/use-attribute-editor";
import { EntityLink } from "@/components/records/entity-link";
import { RailSection, RecordPageShell } from "@/components/records/record-page-shell";
import { CompanyFormSheet } from "./company-form-sheet";
import { DealFormSheet } from "./deal-form-sheet";
import { MergeDialog } from "./merge-dialog";
import { useJobsTab } from "@/components/crm/work-orders/jobs-tab";
import { RecordGroupsControl } from "@/components/crm/registers/record-groups-control";
import { useListHref } from "@/components/crm/registers/list-href";
import { VaneRecordSection } from "@/components/vane/vane-record-section";
import { Person } from "@/components/core";

const ACCOUNT_STATUS_PRESENTATION: Record<string, { label: string; status: CanonicalUiStatus }> = {
  ACTIVE: { label: "Active", status: "passing" },
  ON_HOLD: { label: "On hold", status: "pending" },
  INACTIVE: { label: "Inactive", status: "inactive" },
  BLACKLISTED: { label: "Blacklisted", status: "failing" },
};

const RELATION_LABELS: Record<string, string> = {
  HEAD_OFFICE: "Head office",
  BRANCH: "Branch",
  SUBSIDIARY: "Subsidiary",
  DEPARTMENT: "Department",
};

type CompanyDetail = {
  id: string;
  avatarUrl: string | null;
  emoji: string | null;
  clientNo: string;
  name: string;
  tradingName: string | null;
  registrationNumber: string | null;
  taxNumber: string | null;
  website: string | null;
  industry: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  country: string | null;
  addressLine: string | null;
  billingAddress: string | null;
  companyType: string;
  accountStatus: string;
  notes: string | null;
  parentRelation: string | null;
  customFields: Record<string, unknown> | null;
  assignedTo: { id: string; name: string | null; image?: string | null } | null;
  parent: { id: string; name: string } | null;
  children: Array<{ id: string; name: string; parentRelation: string | null }>;
  people: Array<{
    id: string;
    fullName: string;
    jobTitle: string | null;
    phone: string | null;
  }>;
  deals: Array<{
    id: string;
    title: string;
    status: "OPEN" | "WON" | "LOST";
    value: number | null;
    currency: string;
    stage: { id: string; name: string };
  }>;
  sites: Array<{ id: string; name: string; addressLine: string | null; city: string | null }>;
  activities: LeadActivity[];
  documents?: LeadDocument[];
  supplierItems?: SupplierProfileItem[];
  /** Present only when this company was merged away. */
  redirectTo?: string;
};

export function CompanyDetailPage({ companyId }: { companyId: string }) {
  const router = useRouter();
  const { data: session } = useSession();
  const listHref = useListHref("COMPANY");
  const [mergeOpen, setMergeOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [dealOpen, setDealOpen] = useState(false);
  const [tab, setTab] = useState("timeline");

  const companyQuery = useQuery({
    queryKey: ["crm", "company", companyId],
    queryFn: () => fetchJson<CompanyDetail>(`/api/v2/crm/companies/${companyId}`),
  });
  const edit = useAttributeEditor({
    path: `/api/v2/crm/companies/${companyId}`,
    invalidate: [["crm", "company", companyId], ["crm", "companies"]],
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
    queryKey: ["crm", "field-definitions", "COMPANY"],
    queryFn: () => fetchCrmFieldDefinitions("COMPANY"),
  });

  const definitions: CrmFieldDefinitionRecord[] = fieldsQuery.data?.data ?? [];
  const comments = useRecordComments({ kind: "company", id: companyId });
  const company = companyQuery.data;

  // The work being done for this customer. One sheet raises it — from the
  // actions menu or from the section itself — and afterwards the section it
  // landed in opens, so the page is visibly different for having done it.
  const jobs = useJobsTab({
    ref: { kind: "company", id: companyId },
    currentUserId: session?.user?.id,
    onRaised: () => setTab("jobs"),
  });

  if (companyQuery.isLoading) {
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

  if (companyQuery.error || !company) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Company not found</AlertTitle>
        <AlertDescription>
          {companyQuery.error ? getApiErrorMessage(companyQuery.error) : "It may have been deleted."}
        </AlertDescription>
      </Alert>
    );
  }

  // This record was merged into another one, so its old id still answers.
  // Send the reader to the survivor rather than showing a dead duplicate.
  if (company.redirectTo) {
    router.replace(`/crm/companies/${company.redirectTo}`);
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
      {[company.tradingName, company.city].filter(Boolean).join(" · ")}
      {company.tradingName || company.city ? " · " : null}
      <EntityLink
        href={company.assignedTo ? `/crm/reps/${company.assignedTo.id}` : null}
        muted
      >
        {company.assignedTo ? <Person name={company.assignedTo.name ?? "Unnamed"} src={company.assignedTo.image} /> : "Unassigned"}
      </EntityLink>
    </>
  );

  const wonValue = company.deals
    .filter((deal) => deal.status === "WON")
    .reduce((sum, deal) => sum + (deal.value ?? 0), 0);
  const openDeals = company.deals.filter((deal) => deal.status === "OPEN");
  // Deals may in principle be priced in different currencies; the rail reports
  // in whichever one this company's deals are actually written in.
  const currency = company.deals[0]?.currency ?? "USD";

  const hasHierarchy = Boolean(company.parent) || company.children.length > 0;

  // An account's next step is the next piece of business, and the reason for it
  // is what is already open against it and how long ago anybody last spoke.
  const lastContactAt =
    company.activities.find((activity) => activity.type in CONTACT_ACTIVITY_KIND)?.occurredAt ??
    null;
  const nextStep = resolveNextStep({
    kind: "company",
    daysSinceContact: daysSince(lastContactAt),
    openDeals: openDeals.length,
    // Without this, a blacklisted account was offered "Open a deal" — in amber,
    // because nothing is open against it.
    accountStatus: company.accountStatus,
  });

  return (
    <>
    <RecordPageShell
      icon={ciNavIcon(ci_building)}
      // Which groups it is in, from the record itself.
      toolbar={<RecordGroupsControl entity="COMPANY" recordId={company.id} />}
      backHref={listHref}
      backLabel="Companies"
      primaryAction={
        // A company is an account you sell to. The record had no primary
        // action at all, so the bar on a phone was a back arrow, a search
        // icon, a bell and an overflow menu — nothing to do, on the page
        // where the next piece of business gets started.
        <Button size="sm" className="gap-1.5" onClick={() => setDealOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          New deal
        </Button>
      }
      actions={[
        { label: "Edit", onSelect: () => setEditOpen(true) },
        { label: "Merge a duplicate", onSelect: () => setMergeOpen(true) },
        { label: "Raise a job", onSelect: jobs.raise },
      ]}
      leading={
        <RecordMark
          kind="company"
          name={company.name}
          emoji={company.emoji}
          avatarUrl={company.avatarUrl}
          size="md"
        />
      }
      title={company.name}
      onTitleCommit={(next) => edit.save.mutate({ name: next })}
      reference={company.clientNo}
      figure={wonValue > 0 ? formatMoney(wonValue, currency) : undefined}
      status={ACCOUNT_STATUS_PRESENTATION[company.accountStatus] ?? null}
      subtitle={subtitle}
      kpis={[
        {
          label: "Won revenue",
          value: formatMoney(wonValue, currency),
          tone: wonValue > 0 ? "up" : "default",
          sub: `${company.deals.filter((d) => d.status === "WON").length} won deals`,
        },
        {
          label: "Open pipeline",
          value: formatMoney(
            openDeals.reduce((sum, d) => sum + (d.value ?? 0), 0),
            currency,
          ),
          sub: `${openDeals.length} active deal${openDeals.length === 1 ? "" : "s"}`,
        },
        {
          label: "People",
          value: String(company.people.length),
          sub: company.people[0]?.fullName ?? "No contacts yet",
        },
        {
          label: "Sites",
          value: String(company.sites.length),
          sub: company.city ?? "No primary city",
        },
      ]}
      activeTab={tab}
      attributes={
        <RecordAttributes
          attributes={[
            {
              id: "owner",
              label: "Owner",
              icon: UserRound,
              placeholder: "Unassigned",
              // Red when nobody owns it. An account that is nobody's job is an
              // account nobody sells to, and it was reading as faint grey —
              // the same ink as a field nobody has filled in because nobody
              // needed to.
              tone: company.assignedTo ? "strong" : "alert",
              // A choice, not a label: who owns a record is the property that
              // changes most and was the one you could not change from here.
              ...edit.choice(
                "assignedToId",
                company.assignedTo?.id ?? null,
                ownerOptions,
                "Leave unassigned",
              ),
            },
            {
              id: "phone",
              label: "Phone",
              icon: Phone,
              placeholder: "Not recorded",
              // Monospaced, so the digits line up against the registration and
              // tax numbers below and can be read a group at a time.
              mono: true,
              ...edit.text("phone", company.phone),
            },
            {
              id: "email",
              label: "Email",
              icon: Mail,
              placeholder: "Not recorded",
              ...edit.text("email", company.email),
            },
            {
              id: "website",
              label: "Website",
              // The globe belongs to Country, three rows down. A website is a
              // link somebody opens, and that is the mark for it.
              icon: ExternalLink,
              placeholder: "Not recorded",
              ...edit.text("website", company.website),
            },
            // Was one read-only "Location" reading "Healthcare · Chiredzi".
            // Three columns behind it, so three rows: joined, there was no way
            // to say which part of an address you were correcting.
            {
              id: "address",
              label: "Address",
              icon: MapPin,
              placeholder: "Not recorded",
              ...edit.text("addressLine", company.addressLine),
            },
            {
              id: "city",
              label: "City",
              icon: Buildings,
              placeholder: "Not recorded",
              ...edit.text("city", company.city),
            },
            {
              id: "country",
              label: "Country",
              icon: Globe,
              placeholder: "Not recorded",
              ...edit.text("country", company.country),
            },
            {
              id: "industry",
              label: "Industry",
              icon: Factory,
              placeholder: "Not recorded",
              ...edit.text("industry", company.industry),
            },
            {
              id: "registration",
              label: "Registration no.",
              icon: FileText,
              mono: true,
              placeholder: "Not recorded",
              ...edit.text("registrationNumber", company.registrationNumber),
            },
            {
              id: "tax",
              label: "Tax number",
              icon: Receipt,
              mono: true,
              placeholder: "Not recorded",
              ...edit.text("taxNumber", company.taxNumber),
            },
            ...customFieldAttributes({
              definitions,
              values: company.customFields,
              onCommit: (key, value) =>
                edit.save.mutate({ customFields: { [key]: value } }),
            }),
          ]}
        />
      }
      onTabChange={setTab}
      tabs={[
        {
          value: "timeline",
          label: "Conversation",
          icon: Clock,
          content: (
            <div className="space-y-4">
              <ConversationComposer target={{ kind: "company", id: companyId }} />
              <RecordStory
                events={buildStory({
                  activities: company.activities,
                  documents: company.documents,
                  comments,
                  createdLabel: "Company added",
                })}
              />
            </div>
          ),
        },
        // The company's own graph: who works there, what is being sold to
        // them, and where. These sit directly after the summary because they
        // are what an account page is *for* — a company is mostly a way in to
        // the records hanging off it.
        {
          value: "people",
          label: "People",
          icon: Users,
          count: company.people.length,
          content: <CompanyPeopleTab companyId={companyId} people={company.people} />,
        },
        {
          value: "deals",
          label: "Deals",
          icon: Funnel,
          count: company.deals.length,
          content: (
            <div className="space-y-3">
              <div className="bk-bleed">
                <table className="table" aria-label="Deals with this company">
                  <thead>
                    <tr>
                      <th>Deal</th>
                      <th>Stage</th>
                      <th>State</th>
                      <th className="num">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {company.deals.map((deal) => (
                      <tr key={deal.id}>
                        <td>
                          <EntityLink href={`/crm/deals/${deal.id}`} className="ref font-medium hover:underline">
                            {deal.title}
                          </EntityLink>
                        </td>
                        <td className="muted">{deal.stage.name}</td>
                        <td>
                          <StatusChip
                            status={deal.status === "WON" ? "passing" : deal.status === "LOST" ? "failing" : "pending"}
                            label={deal.status.toLowerCase()}
                          />
                        </td>
                        <td className="num">{deal.value !== null ? formatMoney(deal.value, deal.currency) : "—"}</td>
                      </tr>
                    ))}
                    {company.deals.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="muted py-4 text-center">
                          No deals with this company yet.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          ),
        },
        {
          value: "sites",
          label: "Sites",
          icon: MapPin,
          count: company.sites.length,
          content: (
            <div className="space-y-3">
              <div className="bk-bleed">
                <table className="table" aria-label="Sites for this company">
                  <thead>
                    <tr>
                      <th>Site</th>
                      <th>Address</th>
                      <th>City</th>
                    </tr>
                  </thead>
                  <tbody>
                    {company.sites.map((site) => (
                      <tr key={site.id}>
                        <td>
                          <EntityLink href={`/crm/sites/${site.id}`} className="ref font-medium hover:underline">
                            {site.name}
                          </EntityLink>
                        </td>
                        <td className="muted">{site.addressLine ?? "—"}</td>
                        <td className="muted">{site.city ?? "—"}</td>
                      </tr>
                    ))}
                    {company.sites.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="muted py-4 text-center">
                          No sites recorded for this company yet.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          ),
        },
        tasksTab({ ref: { kind: "company", id: companyId }, currentUserId: session?.user?.id }),
        moneyTab({
          documentCount: (company.documents?.length ?? 0) + (company.supplierItems?.length ?? 0),
          documents: (
            <DocumentList
              basePath={`/api/books/crm/${companyId}`}
              currency={currency}
              documents={company.documents ?? []}
              supplierItems={company.supplierItems ?? []}
              canCreate
            />
          ),
        }),
        paperworkTab({ ref: { kind: "company", id: companyId } }),
        // A job follows the paperwork: it is what the quote turns into.
        jobs.tab,
        automationTab({ ref: { kind: "company", id: companyId } }),
        historyTab({
          ref: { kind: "company", id: companyId },
          activities: company.activities,
        }),
      ]}
      rail={
        <>
          {nextStep ? (
            <RailSection title="Up next">
              <NextStepCard step={nextStep} onAct={() => setDealOpen(true)} />
            </RailSection>
          ) : null}

          <VaneRecordSection type="CrmClient" id={companyId} noun="company" />

          {hasHierarchy ? (
            <RailSection title="Hierarchy">
              {company.parent ? (
                <p className="text-sm">
                  <EntityLink href={`/crm/companies/${company.parent.id}`}>
                    {company.parent.name}
                  </EntityLink>
                  {company.parentRelation ? (
                    <span className="text-sm text-[var(--text-muted)]">
                      {" · "}
                      {RELATION_LABELS[company.parentRelation] ?? company.parentRelation}
                    </span>
                  ) : null}
                </p>
              ) : null}
              {company.children.length > 0 ? (
                <ul className={company.parent ? "mt-2 space-y-1.5" : "space-y-1.5"}>
                  {company.children.map((child) => (
                    <li key={child.id} className="text-sm">
                      <EntityLink href={`/crm/companies/${child.id}`}>
                        {child.name}
                      </EntityLink>
                      {child.parentRelation ? (
                        <span className="text-sm text-[var(--text-muted)]">
                          {" · "}
                          {RELATION_LABELS[child.parentRelation] ?? child.parentRelation}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </RailSection>
          ) : null}

          <RailSection title="Value">
            <p className="acct-stat-value font-mono tabular-nums text-[var(--text-strong)]">{formatMoney(wonValue, currency)}</p>
            <p className="text-sm text-[var(--text-muted)]">
              won so far · {openDeals.length} deal{openDeals.length === 1 ? "" : "s"} still open
            </p>
          </RailSection>

          <CustomFieldDisplay definitions={definitions} values={company.customFields} />
        </>
      }
    />

    <CompanyFormSheet
      open={editOpen}
      onOpenChange={setEditOpen}
      record={{
        id: company.id,
        emoji: company.emoji ?? "",
        avatarUrl: company.avatarUrl ?? "",
        name: company.name,
        tradingName: company.tradingName ?? "",
        companyType: company.companyType,
        registrationNumber: company.registrationNumber ?? "",
        taxNumber: company.taxNumber ?? "",
        website: company.website ?? "",
        industry: company.industry ?? "",
        email: company.email ?? "",
        phone: company.phone ?? "",
        addressLine: company.addressLine ?? "",
        city: company.city ?? "",
        country: company.country ?? "",
        billingAddress: company.billingAddress ?? "",
        accountStatus: company.accountStatus,
        parentClientId: company.parent?.id ?? "",
        parentRelation: company.parentRelation ?? "",
        notes: company.notes ?? "",
        assignedToId: company.assignedTo?.id ?? "",
      }}
      onSaved={() => companyQuery.refetch()}
    />

    <MergeDialog
      entity="COMPANY"
      survivorId={companyId}
      survivorLabel={company.name}
      open={mergeOpen}
      onOpenChange={setMergeOpen}
    />

    <DealFormSheet
      open={dealOpen}
      onOpenChange={setDealOpen}
      defaultClientId={companyId}
      onCreated={() => companyQuery.refetch()}
    />

    {jobs.sheet}
    </>
  );
}
