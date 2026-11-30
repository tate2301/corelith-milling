"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import type { CrmLeadStage } from "@prisma/client";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { dsConfirm } from "@/components/ui/ds-confirm";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { ciNavIcon } from "@/components/books/icons/nav-icon";
import { ci_pipeline } from "@/components/books/icons/glyphs";
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  ChatCircle,
  Checklist,
  Clock,
  FileText,
  Mail,
  Payments,
  Phone,
  Plus,
  Receipt,
  Tag,
  TrendingUp,
  User,
  UserRound,
} from "@/lib/icons";
import { daysSince, resolveNextStep } from "@/lib/crm/tones";
import {
  fetchCrmFieldDefinitions,
  fetchCrmTasks,
  updateCrmLeadStage,
  type CrmFieldDefinitionRecord,
} from "@/lib/crm/crm-v2";
import { visitItemsToQuotationLines } from "@/lib/crm/site-visits";
import type { CrmDocumentLineInput } from "@/lib/crm/accounting-bridge";

import { DocumentList } from "@/components/crm/documents/document-list";
import { EntityLink } from "@/components/records/entity-link";
import { formatMoney, invoiceOutstanding } from "@/components/crm/documents/document-types";
import { LeadFormSheet } from "@/components/crm/leads/lead-form-sheet";
import type { CrmLeadOwner } from "@/lib/crm/crm-v2";
import { LostReasonDialog } from "@/components/crm/leads/lost-reason-dialog";
import {
  CRM_STAGE_LABELS,
  CRM_STAGE_STATUS,
  formatLeadValue,
} from "@/components/crm/leads/stage-config";
import {
  ConversationComposer,
  useComposeShortcut,
  type ComposeRequest,
  type ContactKind,
} from "@/components/crm/collaboration/conversation-composer";
import { useDocumentActions } from "@/components/crm/documents/document-actions";
import { TaskFormSheet } from "@/components/crm/tasks/task-form-sheet";
import { useTaskCompletion } from "@/components/crm/tasks/use-task-completion";
import { FaceStack } from "@/components/records/face-stack";
import { KpiBar, KpiBars, KpiStep, KpiTrack } from "@/components/records/kpi-graphics";
import { ConvertLeadSheet } from "@/components/crm/leads/convert-lead-sheet";
import { VisitReportSheet, type MeasurementDraft } from "@/components/crm/visits/visit-report-sheet";
import { VisitScheduleSheet } from "@/components/crm/visits/visit-schedule-sheet";

import {
  automationTab,
  historyTab,
  moneyTab,
  paperworkTab,
  tasksTab,
  useRecordComments,
} from "@/components/crm/records/record-tabs";
import { EmailPreview, MeetingCard } from "@/components/crm/records/record-panels";
import { STEP_ICON } from "@/components/crm/records/next-step-card";
import { NextActionCard, dueText, type NextAction } from "@/components/crm/records/next-action-card";
import { BillingSection, ContactCounts } from "@/components/crm/records/details-sections";
import { RecordStory } from "@/components/crm/records/record-story";
import { useFeedSocial, useSideThread } from "@/components/crm/records/feed-social";
import { openRecordDetails } from "@/components/records/record-details-panel";
import { customFieldAttributes } from "@/components/records/custom-field-attributes";
import { RecordAttributes } from "@/components/records/record-attributes";
// RailSection comes from the shell rather than being redefined here: this
// file had its own copy, which is why the rail on a lead kept its frames
// when every other record lost theirs.
import { RailSection, RecordPageShell, RecordRelated } from "@/components/records/record-page-shell";
import { RelationAttribute } from "@/components/crm/records/relation-attribute";
import { useAttributeEditor } from "@/components/records/use-attribute-editor";
import { buildStory } from "@/lib/crm/story";
import { AttributesPanel } from "./attributes-panel";
import { StageProgress } from "./stage-progress";
import { VisitsTab } from "./visits-tab";
import { LeadScoreCard } from "./lead-score-card";
import type { LeadAppointment, LeadDetail } from "./lead-types";
import { RecordGroupsControl } from "@/components/crm/registers/record-groups-control";
import { VaneRecordSection } from "@/components/vane/vane-record-section";

/** The channel each of the panel's Call / Email / Message buttons opens. */
const QUICK_CONTACT: Array<{ kind: ContactKind; label: string; icon: typeof Phone }> = [
  { kind: "CALL", label: "Call", icon: Phone },
  { kind: "EMAIL", label: "Email", icon: Mail },
  { kind: "WHATSAPP", label: "Message", icon: ChatCircle },
];

/** Measurements captured on site, shaped into quotation lines for the builder. */
function draftsToLines(drafts: MeasurementDraft[]): CrmDocumentLineInput[] {
  return visitItemsToQuotationLines(
    drafts.map((draft) => ({
      category: draft.category || null,
      description: draft.description,
      quantity: Number(draft.quantity) || 1,
      widthMm: draft.widthMm ? Number(draft.widthMm) : null,
      heightMm: draft.heightMm ? Number(draft.heightMm) : null,
      depthMm: draft.depthMm ? Number(draft.depthMm) : null,
      specNotes: draft.specNotes || null,
      unitPrice: draft.unitPrice ? Number(draft.unitPrice) : null,
    })),
  );
}

export function LeadDetailPage({ leadId }: { leadId: string }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { toast } = useToast();
  const { data: session } = useSession();
  const currentUserId = session?.user?.id;

  const [editOpen, setEditOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [reportFor, setReportFor] = useState<LeadAppointment | null>(null);
  const [pendingLost, setPendingLost] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [quotationPrefill, setQuotationPrefill] = useState<CrmDocumentLineInput[] | undefined>();
  const [tab, setTab] = useState("timeline");
  const [taskOpen, setTaskOpen] = useState(false);
  const [compose, setCompose] = useState<ComposeRequest | null>(null);

  const leadQuery = useQuery({
    queryKey: ["crm-lead", leadId],
    queryFn: () => fetchJson<LeadDetail>(`/api/v2/crm/leads/${leadId}`),
  });

  const fieldsQuery = useQuery({
    queryKey: ["crm", "field-definitions", "LEAD"],
    queryFn: () => fetchCrmFieldDefinitions("LEAD"),
  });
  const edit = useAttributeEditor({
    path: `/api/v2/crm/leads/${leadId}`,
    invalidate: [["crm-lead", leadId], ["crm", "leads"]],
  });

  const teamQuery = useQuery({
    queryKey: ["crm", "team"],
    queryFn: () => fetchJson<{ data: CrmLeadOwner[] }>("/api/v2/crm/team"),
  });

  const owners = useMemo(() => teamQuery.data?.data ?? [], [teamQuery.data]);
  // Comments join the story rather than sitting in a section of their own.
  const comments = useRecordComments({ kind: "lead", id: leadId });
  // Reactions and threads on every item in the feed, and the one thread that
  // has been moved into the Details panel.
  const social = useFeedSocial({ kind: "lead", id: leadId });
  const sideThread = useSideThread(social);
  const definitions: CrmFieldDefinitionRecord[] = fieldsQuery.data?.data ?? [];
  const lead = leadQuery.data;

  // The same list, under the same key, as the Tasks section, so ticking one
  // off in either place moves the other.
  const taskRecord = useMemo(() => ({ leadId }), [leadId]);
  const tasksQuery = useQuery({
    queryKey: ["crm-tasks", "record", taskRecord],
    queryFn: () => fetchCrmTasks({ ...taskRecord, queue: "ALL", limit: 100 }),
  });
  const completion = useTaskCompletion({ currentUserId });

  // Quote, Invoice, Record payment and Remind, from wherever they are pressed.
  const money = useDocumentActions({
    basePath: `/api/v2/crm/leads/${leadId}`,
    currency: lead?.currency ?? "USD",
  });

  /** Open the composer, on the conversation, ready for this. */
  const openComposer = useCallback((mode: ComposeRequest["mode"], kind?: ContactKind) => {
    setTab("timeline");
    setCompose({ mode, kind, nonce: Date.now() });
  }, []);
  useComposeShortcut(useCallback(() => openComposer("COMMENT"), [openComposer]));

  const archive = useMutation({
    mutationFn: (archived: boolean) =>
      fetchJson(`/api/v2/crm/leads/${leadId}/archive`, {
        method: "POST",
        body: JSON.stringify({ archived }),
      }),
    onSuccess: (_result, archived) => {
      queryClient.invalidateQueries({ queryKey: ["crm-lead", leadId] });
      queryClient.invalidateQueries({ queryKey: ["crm", "leads"] });
      toast({
        title: archived ? "Archived" : "Back in the pipeline",
        description: archived
          ? "It is out of the lists and the board. Restore it from this menu."
          : undefined,
      });
    },
    onError: (error) =>
      toast({
        title: "Could not archive that lead",
        description: getApiErrorMessage(error),
        variant: "destructive",
      }),
  });

  const remove = useMutation({
    mutationFn: () => fetchJson(`/api/v2/crm/leads/${leadId}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["crm", "leads"] });
      toast({ title: "Deleted" });
      // Nothing left to look at — the record this page is about is gone.
      router.push("/crm/leads");
    },
    onError: (error) =>
      toast({
        title: "Could not delete that lead",
        description: getApiErrorMessage(error),
        variant: "destructive",
      }),
  });

  const setArchived = (archived: boolean) => archive.mutate(archived);

  const confirmDelete = async () => {
    const confirmed = await dsConfirm({
      title: "Delete this lead for good?",
      description:
        "Its calls, notes, visits, tasks and files go with it, and none of it comes back. Archiving keeps the record and takes it out of the pipeline.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) remove.mutate();
  };

  const changeStage = useMutation({
    mutationFn: ({ stage, lostReason }: { stage: CrmLeadStage; lostReason?: string }) =>
      updateCrmLeadStage(leadId, stage, lostReason),
    onSuccess: (_result, { stage }) => {
      queryClient.invalidateQueries({ queryKey: ["crm-lead", leadId] });
      queryClient.invalidateQueries({ queryKey: ["crm", "leads"] });
      toast({ title: `Moved to ${CRM_STAGE_LABELS[stage]}` });
    },
    onError: (error) =>
      toast({
        title: "Could not change the stage",
        description: getApiErrorMessage(error),
        variant: "destructive",
      }),
  });

  if (leadQuery.isLoading) {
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

  if (leadQuery.error || !lead) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Lead not found</AlertTitle>
        <AlertDescription>
          {leadQuery.error ? getApiErrorMessage(leadQuery.error) : "It may have been deleted."}
        </AlertDescription>
      </Alert>
    );
  }

  const openTasks = (tasksQuery.data?.data ?? [])
    .filter((task) => task.status === "OPEN")
    .sort((x, y) => new Date(x.dueAt).getTime() - new Date(y.dueAt).getTime());
  const nextVisit = lead.appointments.find((visit) => visit.status === "SCHEDULED");
  const lastContactAt = lead.activities.find((activity) =>
    ["CALL", "EMAIL", "WHATSAPP", "MEETING", "NOTE"].includes(activity.type),
  )?.occurredAt;
  const canQuote = Boolean(lead.clientId || lead.contactName || lead.title);

  const lastEmail = (() => {
    const found = lead.activities.find((activity) => activity.type === "EMAIL");
    return found
      ? { id: found.id, subject: found.subject, body: found.body, at: found.occurredAt }
      : null;
  })();
  const openInvoices = lead.documents.filter(
    (doc) => doc.type === "INVOICE" && doc.invoice && invoiceOutstanding(doc.invoice) > 0,
  );
  const totalOutstanding = openInvoices.reduce(
    (sum, doc) => sum + (doc.invoice ? invoiceOutstanding(doc.invoice) : 0),
    0,
  );
  const latestQuote = lead.documents.find((doc) => doc.type === "QUOTATION");
  const invoicedTotal = lead.documents
    .filter((doc) => doc.type === "INVOICE" && doc.invoice && doc.invoice.status !== "VOIDED")
    .reduce((sum, doc) => sum + (doc.invoice?.total ?? 0), 0);
  const paidShare = invoicedTotal > 0 ? ((invoicedTotal - totalOutstanding) / invoicedTotal) * 100 : 0;

  /**
   * What this lead is actually waiting on.
   *
   * Read off the record rather than off the stage alone: a lead sitting in
   * Qualified with a visit already booked wants a different verb from one
   * nobody has been out to. An archived or converted lead gets no verb at all
   * — there is no next step on a record that has left the pipeline.
   */
  const nextStep = lead.archivedAt
    ? null
    : resolveNextStep({
        kind: "lead",
        stage: lead.stage,
        daysSinceContact: daysSince(lastContactAt ?? lead.firstContactAt),
        scheduled: Boolean(openTasks[0] || nextVisit),
        visitBooked: Boolean(nextVisit),
        visitDone: lead.appointments.some((visit) => visit.status === "COMPLETED"),
        quoteSent: Boolean(latestQuote),
        quoteAnswered: Boolean(latestQuote?.approval?.respondedAt),
        owed: totalOutstanding > 0,
        converted: Boolean(lead.convertedDealId),
      });

  // Where each verb goes. Every one of these is a sheet or a section this page
  // already owns — a button that opens nothing is worse than no button.
  const takeNextStep = () => {
    switch (nextStep?.action) {
      case "visit":
        setScheduleOpen(true);
        return;
      case "convert":
        setConvertOpen(true);
        return;
      case "quote":
        money.create("quotation");
        return;
      case "payment":
        if (openInvoices[0]) money.openPayment(openInvoices[0]);
        else setTab("documents");
        return;
      case "chase":
        setTab("documents");
        return;
      default:
        // A call is booked as a follow-up with a date on it.
        setTaskOpen(true);
    }
  };

  const nextActions: NextAction[] = [
    ...(nextStep
      ? [
          {
            id: `step-${nextStep.action}`,
            icon: STEP_ICON[nextStep.action],
            title: nextStep.label,
            meta:
              nextStep.action === "payment" && openInvoices[0]?.invoice
                ? `${openInvoices[0].invoice.invoiceNumber} · ${formatMoney(invoiceOutstanding(openInvoices[0].invoice), lead.currency)} not collected`
                : nextStep.reason,
            due: nextStep.urgent ? "Now" : null,
            urgent: nextStep.urgent,
            act: { label: nextStep.label, onAct: takeNextStep },
          },
        ]
      : []),
    ...openTasks.map((task) => {
      const due = dueText(task.dueAt);
      return {
        id: task.id,
        icon: Checklist,
        title: task.title,
        meta: task.assignedTo?.name ?? null,
        due: due.text,
        urgent: due.late,
        act: { label: "Open", onAct: () => setTab("tasks") },
        onDone: () => completion.toggle(task),
      };
    }),
  ];

  return (
    <RecordPageShell
      icon={ciNavIcon(ci_pipeline)}
      toolbar={
        <>
          <span className="rec-bgroup-joined">
            <Button
              size="sm"
              variant="secondary"
              disabled={!canQuote}
              title={canQuote ? "New quotation" : "Name a contact or a company before quoting"}
              onClick={() => money.create("quotation")}
            >
              <FileText className="size-4" aria-hidden="true" />
              Quote
            </Button>
            <Button size="sm" variant="secondary" title="New task" onClick={() => setTaskOpen(true)}>
              <Plus className="size-4" aria-hidden="true" />
              Task
            </Button>
          </span>
        </>
      }
      backHref="/crm/leads"
      backLabel="All leads"
      title={lead.title ?? lead.leadNo}
      onTitleCommit={(next) => edit.save.mutate({ title: next })}
      reference={lead.leadNo}
      // An archived lead that looks exactly like a live one is how somebody
      // spends ten minutes working a record that is not in anybody's pipeline.
      // The chip is the first thing read on the page, so it says so there.
      status={
        lead.archivedAt
          ? { status: "inactive", label: lead.convertedAt ? "Converted" : "Archived" }
          : { status: CRM_STAGE_STATUS[lead.stage], label: CRM_STAGE_LABELS[lead.stage] }
      }
      subtitle={
        <>
          <EntityLink href={lead.clientId ? `/crm/companies/${lead.clientId}` : null} muted>
            {lead.client?.name ?? "No client"}
          </EntityLink>
          {" · "}
          {/* An unassigned lead is nobody's job, which is the single most
              common reason one goes quiet. It reads as a warning rather than
              as another grey name. */}
          {lead.assignedTo ? (
            <FaceStack people={[{ id: lead.assignedTo.id, name: lead.assignedTo.name }]} />
          ) : null}
          {lead.assignedTo ? (
            <EntityLink href={`/crm/reps/${lead.assignedTo.id}`} muted>
              {lead.assignedTo.name}
            </EntityLink>
          ) : (
            <span className="font-semibold text-[var(--status-error-text)]">Unassigned</span>
          )}
        </>
      }
      kpis={[
        {
          label: "Estimated value",
          icon: <Payments />,
          value: formatLeadValue(lead.estimatedValue, lead.currency),
          sub: lead.probability != null ? `${lead.probability}% likelihood` : "Unscored likelihood",
          graphic: <KpiStep percent={lead.probability} />,
        },
        {
          label: "Latest quote",
          icon: <FileText />,
          value: latestQuote ? formatMoney(latestQuote.amount, latestQuote.currency) : "—",
          sub: latestQuote ? latestQuote.quotation?.quotationNumber ?? "Quotation sent" : "No quotation yet",
          graphic: (
            <KpiTrack
              reached={[
                Boolean(latestQuote),
                Boolean(latestQuote?.approval?.firstViewedAt || latestQuote?.approval?.respondedAt),
                Boolean(latestQuote?.approval?.respondedAt),
              ]}
            />
          ),
        },
        {
          label: "Outstanding",
          icon: <Receipt />,
          value: formatMoney(totalOutstanding, lead.currency),
          tone: totalOutstanding > 0 ? "warn" : "default",
          sub: `${openInvoices.length} open invoice${openInvoices.length === 1 ? "" : "s"}`,
          action:
            openInvoices[0] != null
              ? { label: "Record payment", onClick: () => money.openPayment(openInvoices[0]) }
              : null,
          graphic: <KpiBar share={paidShare} />,
        },
        {
          label: "Open tasks and visits",
          icon: <CalendarCheck />,
          value: String(openTasks.length + (nextVisit ? 1 : 0)),
          tone: openTasks.some((task) => dueText(task.dueAt).late) ? "warn" : "default",
          sub: `${lead.appointments.length} visit${lead.appointments.length === 1 ? "" : "s"} total`,
          action: { label: "Book visit", onClick: () => setScheduleOpen(true) },
          graphic: <KpiBars count={openTasks.length + (nextVisit ? 1 : 0)} />,
        },
      ]}
      related={
        <RecordRelated
          items={[
            lead.clientId && lead.client
              ? {
                  href: `/crm/companies/${lead.clientId}`,
                  label: lead.client.name,
                  dot: "bg-[var(--brand)]",
                }
              : null,
            lead.convertedDealId
              ? {
                  href: `/crm/deals/${lead.convertedDealId}`,
                  label: "The deal it became",
                  dot: "bg-[var(--tone-warn)]",
                }
              : null,
          ].filter((item) => item !== null)}
        />
      }
      primaryAction={
        // Converting is the one thing a qualified lead exists to do — until it
        // has done it. A converted lead is history, and the useful move from
        // here is following the business to where it went, so the bar offers
        // that instead of a verb that would now fail.
        lead.convertedDealId ? (
          <Button asChild size="sm" variant="secondary" className="gap-1.5">
            <Link href={`/crm/deals/${lead.convertedDealId}`}>
              Open the deal
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        ) : (
          <Button size="sm" className="gap-1.5" onClick={() => setConvertOpen(true)}>
            <ArrowRight className="h-3.5 w-3.5" />
            Convert to deal
          </Button>
        )
      }
      actions={[
        { label: "Edit", onSelect: () => setEditOpen(true) },
        { label: "Schedule a visit", onSelect: () => setScheduleOpen(true) },
        // A lead had no ending short of dragging it to Lost, which is a claim
        // about the business. A duplicate or a wrong number is not lost, it is
        // just not wanted — so archiving is offered first, and deleting sits
        // under it for the row that should never have existed.
        lead.archivedAt
          ? { label: "Restore from archive", onSelect: () => setArchived(false) }
          : { label: "Archive", onSelect: () => setArchived(true) },
        {
          label: "Delete",
          destructive: true,
          onSelect: () => confirmDelete(),
        },
      ]}
      attributes={
        // A lead had no property list at all, which is why nothing on it
        // could be corrected without opening the edit form.
        <RecordAttributes
          attributes={[
            {
              id: "value",
              label: "Value",
              icon: Payments,
              // The figure the whole record is about, so it is drawn as one:
              // mono and heavy, in the strongest ink on the page. `mono` alone
              // made it the same weight and colour as a phone number.
              tone: "money",
              placeholder: "Not sized",
              ...edit.numeric("estimatedValue", lead.estimatedValue),
              // With its currency, through the same helper the board and the
              // list use, so one lead's value never reads two ways.
              formatted:
                lead.estimatedValue == null
                  ? null
                  : formatLeadValue(lead.estimatedValue, lead.currency),
            },
            {
              id: "probability",
              label: "Likelihood",
              icon: TrendingUp,
              mono: true,
              placeholder: "Not scored",
              ...edit.numeric("probability", lead.probability),
              // A bare "0" beside the word Likelihood is not a percentage,
              // it is a number nobody can act on — the same rule that makes
              // money carry its currency. Editing still opens on the number.
              formatted: lead.probability == null ? null : `${lead.probability}%`,
            },
            {
              id: "company",
              label: "Company",
              icon: Building2,
              // The same blue a company wears in the table beside this one.
              // Left off when there is nothing linked, so the picker's own
              // placeholder stays the quiet grey a placeholder should be.
              tone: lead.client ? "link" : undefined,
              display: (
                <RelationAttribute
                  value={lead.client?.name ?? null}
                  href={lead.clientId ? `/crm/companies/${lead.clientId}` : null}
                  types={["COMPANY"]}
                  placeholder="No company"
                  searchPlaceholder="Search companies"
                  onPick={(record) => edit.save.mutate({ clientId: record.id })}
                  onClear={() => edit.save.mutate({ clientId: null })}
                />
              ),
            },
            {
              id: "contact",
              label: "Contact",
              icon: User,
              placeholder: "Nobody named",
              ...edit.text("contactName", lead.contactName),
            },
            {
              id: "phone",
              label: "Phone",
              icon: Phone,
              placeholder: "Not recorded",
              // Monospaced, so the digits line up against the numbers in the
              // rows above and below and can be read a group at a time.
              mono: true,
              ...edit.text("contactPhone", lead.contactPhone),
            },
            {
              id: "email",
              label: "Email",
              icon: Mail,
              placeholder: "Not recorded",
              ...edit.text("contactEmail", lead.contactEmail),
            },
            {
              // The canvas puts Owner in the property list, and it is the row
              // it draws red: a lead nobody owns is nobody's job, which is the
              // commonest reason one goes cold. It was only ever in the rail's
              // Details panel, at the bottom of a column, in grey.
              id: "owner",
              label: "Owner",
              icon: UserRound,
              placeholder: "Unassigned",
              tone: lead.assignedTo ? "strong" : "alert",
              ...edit.choice(
                "assignedToId",
                lead.assignedTo?.id ?? null,
                owners.map((member) => ({
                  value: member.id,
                  label: member.name ?? "Unnamed",
                })),
                "Leave unassigned",
              ),
            },
            {
              id: "source",
              label: "Source",
              icon: Tag,
              placeholder: "Not recorded",
              ...edit.text("source", lead.source),
            },
            {
              id: "groups",
              label: "Groups",
              icon: Tag,
              display: <RecordGroupsControl entity="LEAD" recordId={lead.id} />,
            },
            ...customFieldAttributes({
              definitions,
              values: lead.customFields ?? null,
              onCommit: (key, value) =>
                edit.save.mutate({ customFields: { [key]: value } }),
            }),
          ]}
        />
      }
      panelView={sideThread.panelView}
      quickActions={QUICK_CONTACT.map((entry) => {
        const Icon = entry.icon;
        return (
          <Button
            key={entry.kind}
            size="sm"
            variant="secondary"
            onClick={() => openComposer("CONTACT", entry.kind)}
          >
            <Icon className="size-4" aria-hidden="true" />
            {entry.label}
          </Button>
        );
      })}
      railHead={
        <BillingSection
          documents={lead.documents}
          currency={lead.currency}
          onOpen={() => setTab("documents")}
          onRecordPayment={money.openPayment}
          onRemind={money.openEmail}
          onQuote={canQuote ? () => money.create("quotation") : undefined}
        />
      }
      stage={
        <StageProgress
          stage={lead.stage}
          disabled={changeStage.isPending}
          onChange={(stage) => {
            if (stage === lead.stage) return;
            if (stage === "LOST") {
              setPendingLost(true);
              return;
            }
            changeStage.mutate({ stage });
          }}
        />
      }
      activeTab={tab}
      onTabChange={setTab}
      tabs={[
        {
          // Named Overview, because on a phone the summary is rendered above
          // it and the two read as one thing: what this lead is worth and what
          // is next, then what has actually happened to it.
          value: "timeline",
          label: "Conversation",
          icon: Clock,
          content: (
            <div className="rec-conv space-y-4">
              <NextActionCard actions={nextActions} onNewTask={() => setTaskOpen(true)} />
              <ConversationComposer target={{ kind: "lead", id: leadId }} request={compose} />
              {/* The whole story, not just the activity table: visits, tasks,
                  documents and the day it arrived, in one order. */}
              <RecordStory
                filterable
                social={social}
                sideKey={sideThread.sideKey}
                onOpenThread={(source) => {
                  sideThread.open(source);
                  openRecordDetails();
                }}
                events={buildStory({
                  activities: lead.activities,
                  tasks: lead.followUps,
                  visits: lead.appointments,
                  documents: lead.documents,
                  // What people said belongs in the same order as what
                  // happened. `buildStory` has always taken comments.
                  comments,
                  createdAt: lead.createdAt,
                  createdLabel: `Lead ${lead.leadNo} came in`,
                })}
                emptyMessage="Nothing has happened on this lead yet. Log a call or a note above to start the trail."
              />
            </div>
          ),
        },
        moneyTab({
          documentCount: lead.documents.length,
          documents: (
            <DocumentList
              basePath={`/api/v2/crm/leads/${leadId}`}
              currency={lead.currency}
              documents={lead.documents}
              // A lead with a name to bill can be quoted; the company is
              // created from the contact if there is not one already.
              canCreate={Boolean(lead.clientId || lead.contactName || lead.title)}
              prefillLines={quotationPrefill}
              onPrefillConsumed={() => setQuotationPrefill(undefined)}
            />
          ),
        }),
        paperworkTab({
          ref: { kind: "lead", id: leadId },
        }),
        {
          value: "visits",
          label: "Visits",
          icon: CalendarCheck,
          count: lead.appointments.length,
          // A visit that has happened and has not been written up is the thing
          // on a lead most likely to be forgotten.
          attention: lead.appointments.some(
            (visit) => visit.status === "SCHEDULED" && new Date(visit.scheduledStart) < new Date(),
          ),
          content: (
            <VisitsTab
              appointments={lead.appointments}
              onSchedule={() => setScheduleOpen(true)}
              onOpenReport={setReportFor}
            />
          ),
        },
        {
          ...tasksTab({ ref: { kind: "lead", id: leadId }, currentUserId }),
          count: openTasks.length,
          attention: openTasks.some((task) => dueText(task.dueAt).late),
        },
        automationTab({ ref: { kind: "lead", id: leadId } }),
        historyTab({
          ref: { kind: "lead", id: leadId },
          activities: lead.activities,
        }),
      ]}
      rail={
        <>
          {/* No "Worth" panel here any more.

              The figure is at the end of the record's toolbar, where it stays
              in view while the conversation scrolls — see `figure` below. A
              copy at the top of this column was the same number twice on one
              screen, and it was the copy that scrolled away.

              What is left is the score, which is not a headline but a
              breakdown: a number, a band, and the reasons for both. */}
          {lead.scoreBreakdown ? (
            <RailSection title="How warm">
              <LeadScoreCard score={lead.scoreBreakdown} />
            </RailSection>
          ) : null}

          <VaneRecordSection type="CrmLead" id={leadId} noun="lead" />

          {nextVisit ? (
            <RailSection title="Next visit">
              <MeetingCard
                meeting={{
                  id: nextVisit.id,
                  title: nextVisit.title,
                  scheduledStart: nextVisit.scheduledStart,
                  location: nextVisit.location,
                }}
                action={
                  <Button size="sm" variant="outline" onClick={() => setReportFor(nextVisit)}>
                    Write it up
                  </Button>
                }
              />
            </RailSection>
          ) : null}

          <ContactCounts
            counts={[
              {
                key: "call",
                label: "Calls",
                value: lead.activities.filter((activity) => activity.type === "CALL").length,
                onLog: () => openComposer("CONTACT", "CALL"),
              },
              {
                key: "email",
                label: "Emails",
                value: lead.activities.filter((activity) => activity.type === "EMAIL").length,
                onLog: () => openComposer("CONTACT", "EMAIL"),
              },
              {
                key: "note",
                label: "Notes",
                value:
                  comments.length +
                  lead.activities.filter((activity) => activity.type === "NOTE").length,
                onLog: () => openComposer("COMMENT"),
              },
            ]}
          />

          <RailSection title="Last email">
            <EmailPreview message={lastEmail} />
            {lastEmail ? (
              <Button
                size="sm"
                variant="secondary"
                className="mt-2"
                onClick={() => openComposer("CONTACT", "EMAIL")}
              >
                <Mail className="size-4" aria-hidden="true" />
                Log a reply
              </Button>
            ) : null}
          </RailSection>

          <RailSection title="Details">
            <AttributesPanel lead={lead} />
          </RailSection>
        </>
      }
    >


      <LeadFormSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        owners={owners}
        initial={{
          id: lead.id,
          title: lead.title ?? "",
          clientId: lead.clientId ?? "",
          contactName: lead.contactName ?? "",
          contactEmail: lead.contactEmail ?? "",
          contactPhone: lead.contactPhone ?? "",
          stage: lead.stage,
          estimatedValue: lead.estimatedValue !== null ? String(lead.estimatedValue) : "",
          currency: lead.currency,
          probability: lead.probability !== null ? String(lead.probability) : "",
          services: lead.services,
          source: lead.source ?? "",
          sourceChannel: lead.sourceChannel ?? "MANUAL",
          assignedToId: lead.assignedTo?.id ?? "",
        }}
      />

      <VisitScheduleSheet
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        subject={{ leadId, clientId: lead.clientId }}
        defaultLocation={
          [lead.client?.addressLine, lead.client?.city].filter(Boolean).join(", ") || null
        }
        owners={owners}
        currentUserId={currentUserId}
      />

      <VisitReportSheet
        open={Boolean(reportFor)}
        onOpenChange={(next) => (!next ? setReportFor(null) : undefined)}
        appointmentId={reportFor?.id ?? null}
        appointmentNo={reportFor?.appointmentNo}
        onCompleted={(items, drafted) => {
          // What the forms drafted from the measurements first, then anything
          // measured item by item.
          const lines = [...drafted, ...draftsToLines(items)];
          if (lines.length === 0 || !lead.clientId) return;
          // Straight from the site into a priced quotation — the whole point of
          // capturing measurements in a structured form.
          setQuotationPrefill(lines);
          setTab("documents");
          toast({
            title: "Ready to quote",
            description: `${lines.length} line${lines.length === 1 ? "" : "s"} from the visit carried into a new quotation.`,
          });
        }}
      />

      <TaskFormSheet
        open={taskOpen}
        onOpenChange={setTaskOpen}
        record={taskRecord}
        currentUserId={currentUserId}
        onCreated={() => setTaskOpen(false)}
      />

      {money.surfaces}
      {completion.dialogs}

      <ConvertLeadSheet open={convertOpen} onOpenChange={setConvertOpen} leadId={leadId} />

      <LostReasonDialog
        open={pendingLost}
        leadLabel={lead.title ?? lead.leadNo}
        isPending={changeStage.isPending}
        onCancel={() => setPendingLost(false)}
        onConfirm={(reason) =>
          changeStage.mutate(
            { stage: "LOST", lostReason: reason },
            { onSettled: () => setPendingLost(false) },
          )
        }
      />
    </RecordPageShell>
  );
}
