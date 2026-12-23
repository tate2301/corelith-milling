"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BkQuietTools, downloadCsv } from "@/components/books/bk-list";
import { BooksError, BooksLoading } from "@/components/books/books-state";
import {
  Amt,
  BkEmpty,
  BkFilter,
  BkFinding,
  BkNote,
  BkPage,
  BkScroll,
  BkTabs,
  BkTools,
  None,
  St,
  Worksheet,
  type WsColumn,
} from "@/components/books/ui";
import {
  Button,
  Drawer,
  DrawerSection,
  Field,
  Icon,
  Input,
  Select,
  Switch,
} from "@/components/core";
import { KitPage } from "@/components/management/ui";
import { PayrollShell } from "@/components/payroll/payroll-shell";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

type Band = {
  id?: string;
  lowerBound: string;
  upperBound: string | null;
  ratePercent: string;
  deductAmount: string;
};

type PayeTable = {
  id: string;
  currency: string;
  cycle: string;
  label: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  source: string | null;
  isSeeded: boolean;
  bands: Band[];
};

type StatutoryRate = {
  id: string;
  key: string;
  currency: string | null;
  ratePercent: string;
  ceilingAmount: string | null;
  floorAmount: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  source: string | null;
  isSeeded: boolean;
};

type TaxCredit = {
  id: string;
  key: string;
  currency: string;
  amount: string | null;
  ratePercent: string | null;
  effectiveFrom: string;
  effectiveTo?: string | null;
  source?: string | null;
  isSeeded: boolean;
};

type NecAgreement = {
  id: string;
  councilName: string;
  currency: string;
  employeeRatePercent: string | null;
  employeeFixedAmount: string | null;
  employerRatePercent: string | null;
  employerFixedAmount: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  source: string | null;
  isActive?: boolean;
};

type StatutoryResponse = {
  asOf: string;
  seededCount: number;
  payeTables: PayeTable[];
  rates: StatutoryRate[];
  credits: TaxCredit[];
  necAgreements: NecAgreement[];
  can?: { configure: boolean };
};

const RATE_LABELS: Record<string, string> = {
  AIDS_LEVY: "National AIDS Trust Fund (AIDS Levy)",
  NSSA_POBS_EMPLOYEE: "NSSA Pension — employee share",
  NSSA_POBS_EMPLOYER: "NSSA Pension — employer share",
  NSSA_APWCS: "NSSA Accident Prevention & Workers' Compensation",
  STANDARDS_DEVELOPMENT_LEVY: "Standards Development Levy (SDL)",
  SDF: "Standards Development Fund (SDF)",
  ZIMDEF: "ZIMDEF training levy",
  BONUS_EXEMPTION: "Annual bonus tax-free threshold",
};

const RATE_BASIS: Record<string, string> = {
  AIDS_LEVY: "PAYE after tax credits",
  NSSA_POBS_EMPLOYEE: "Insurable earnings, capped monthly",
  NSSA_POBS_EMPLOYER: "Insurable earnings, capped monthly",
  NSSA_APWCS: "Insurable earnings (employer only)",
  STANDARDS_DEVELOPMENT_LEVY: "Gross payroll (employer only)",
  SDF: "Gross payroll (employer only)",
  ZIMDEF: "Gross payroll (employer only)",
  BONUS_EXEMPTION: "Annual bonus exemption ceiling",
};

const CREDIT_LABELS: Record<string, string> = {
  MEDICAL_AID: "Medical aid & expenses credit",
  ELDERLY: "Elderly person credit (age 55+)",
  DISABILITY: "Disabled / blind person credit",
  BLIND_PERSON: "Blind person credit",
  DISABLED_PERSON: "Disabled person credit",
  ELDERLY_PERSON: "Elderly person credit (age 55+)",
  MEDICAL_EXPENSES: "Medical aid & expenses credit",
};

function monthOptions() {
  const options: Array<{ value: string; label: string }> = [];
  const now = new Date();
  for (let offset = -2; offset < 10; offset += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    options.push({
      value: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
      label: date.toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    });
  }
  return options;
}

function band(row: Band) {
  const lower = Number(row.lowerBound).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const upper = row.upperBound
    ? Number(row.upperBound).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : "and above";
  return row.upperBound ? `${lower} – ${upper}` : `${lower} ${upper}`;
}

type TabView = "paye" | "rates" | "credits" | "nec";

type FlattenedBand = Band & {
  tableId: string;
  table: PayeTable;
  currency: string;
  cycle: string;
  source: string | null;
  isSeeded: boolean;
};

type EditableBand = {
  lowerBound: string;
  upperBound: string;
  ratePercent: string;
  deductAmount: string;
};

export function StatutoryTablesContent({ embedded = false }: { embedded?: boolean } = {}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const months = React.useMemo(() => monthOptions(), []);
  const [asOf, setAsOf] = React.useState(months[2]?.value ?? months[0].value);
  const [tab, setTab] = React.useState<TabView>("paye");
  const [search, setSearch] = React.useState("");

  // Drawer state
  const [payeOpen, setPayeOpen] = React.useState(false);
  const [editingPayeId, setEditingPayeId] = React.useState<string | undefined>(undefined);
  const [payeCurrency, setPayeCurrency] = React.useState("USD");
  const [payeCycle, setPayeCycle] = React.useState<"MONTHLY" | "FORTNIGHTLY">("MONTHLY");
  const [payeLabel, setPayeLabel] = React.useState("");
  const [payeEffective, setPayeEffective] = React.useState(`${asOf}-01`);
  const [payeSource, setPayeSource] = React.useState("");
  const [payeBands, setPayeBands] = React.useState<EditableBand[]>([
    { lowerBound: "0", upperBound: "100", ratePercent: "0", deductAmount: "0" },
  ]);

  const [rateOpen, setRateOpen] = React.useState(false);
  const [editingRateId, setEditingRateId] = React.useState<string | undefined>(undefined);
  const [rateKey, setRateKey] = React.useState("NSSA_POBS_EMPLOYEE");
  const [rateCurrency, setRateCurrency] = React.useState("USD");
  const [ratePercent, setRatePercent] = React.useState("4.5");
  const [rateCeiling, setRateCeiling] = React.useState("700");
  const [rateFloor, setRateFloor] = React.useState("");
  const [rateEffective, setRateEffective] = React.useState(`${asOf}-01`);
  const [rateSource, setRateSource] = React.useState("");

  const [creditOpen, setCreditOpen] = React.useState(false);
  const [editingCreditId, setEditingCreditId] = React.useState<string | undefined>(undefined);
  const [creditKey, setCreditKey] = React.useState("ELDERLY");
  const [creditCurrency, setCreditCurrency] = React.useState("USD");
  const [creditAmount, setCreditAmount] = React.useState("");
  const [creditRate, setCreditRate] = React.useState("");
  const [creditEffective, setCreditEffective] = React.useState(`${asOf}-01`);
  const [creditSource, setCreditSource] = React.useState("");

  const [necOpen, setNecOpen] = React.useState(false);
  const [editingNecId, setEditingNecId] = React.useState<string | undefined>(undefined);
  const [necCouncil, setNecCouncil] = React.useState("");
  const [necCurrency, setNecCurrency] = React.useState("USD");
  const [necEmpRate, setNecEmpRate] = React.useState("");
  const [necEmpFixed, setNecEmpFixed] = React.useState("");
  const [necEmprRate, setNecEmprRate] = React.useState("");
  const [necEmprFixed, setNecEmprFixed] = React.useState("");
  const [necEffective, setNecEffective] = React.useState(`${asOf}-01`);
  const [necSource, setNecSource] = React.useState("");
  const [necActive, setNecActive] = React.useState(true);

  const query = useQuery({
    queryKey: ["hr", "statutory", asOf],
    queryFn: () => fetchJson<StatutoryResponse>(`/api/payroll/statutory?asOf=${asOf}`),
  });

  const data = query.data;
  const canConfigure = data?.can?.configure ?? true;

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      fetchJson("/api/payroll/statutory", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast({ title: "Statutory table saved", variant: "success" });
      setPayeOpen(false);
      setRateOpen(false);
      setCreditOpen(false);
      setNecOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["hr", "statutory"] });
    },
    onError: (err) => {
      toast({
        title: "Could not save statutory table",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const openPayeDrawer = (table?: PayeTable) => {
    if (table) {
      setEditingPayeId(table.id);
      setPayeCurrency(table.currency);
      setPayeCycle(table.cycle === "FORTNIGHTLY" ? "FORTNIGHTLY" : "MONTHLY");
      setPayeLabel(table.label);
      setPayeEffective(String(table.effectiveFrom).slice(0, 10));
      setPayeSource(table.source ?? "");
      setPayeBands(
        table.bands.length > 0
          ? table.bands.map((b) => ({
              lowerBound: String(b.lowerBound),
              upperBound: b.upperBound != null ? String(b.upperBound) : "",
              ratePercent: String(b.ratePercent),
              deductAmount: String(b.deductAmount),
            }))
          : [{ lowerBound: "0", upperBound: "100", ratePercent: "0", deductAmount: "0" }],
      );
    } else {
      setEditingPayeId(undefined);
      setPayeCurrency("USD");
      setPayeCycle("MONTHLY");
      setPayeLabel(`${asOf} monthly USD`);
      setPayeEffective(`${asOf}-01`);
      setPayeSource("");
      setPayeBands([
        { lowerBound: "0", upperBound: "100", ratePercent: "0", deductAmount: "0" },
        { lowerBound: "100.01", upperBound: "300", ratePercent: "20", deductAmount: "20" },
        { lowerBound: "300.01", upperBound: "", ratePercent: "25", deductAmount: "35" },
      ]);
    }
    setPayeOpen(true);
  };

  const openRateDrawer = (rate?: StatutoryRate) => {
    if (rate) {
      setEditingRateId(rate.id);
      setRateKey(rate.key);
      setRateCurrency(rate.currency ?? "");
      setRatePercent(String(rate.ratePercent));
      setRateCeiling(rate.ceilingAmount != null ? String(rate.ceilingAmount) : "");
      setRateFloor(rate.floorAmount != null ? String(rate.floorAmount) : "");
      setRateEffective(String(rate.effectiveFrom).slice(0, 10));
      setRateSource(rate.source ?? "");
    } else {
      setEditingRateId(undefined);
      setRateKey("NSSA_POBS_EMPLOYEE");
      setRateCurrency("USD");
      setRatePercent("4.5");
      setRateCeiling("700");
      setRateFloor("");
      setRateEffective(`${asOf}-01`);
      setRateSource("");
    }
    setRateOpen(true);
  };

  const openCreditDrawer = (credit?: TaxCredit) => {
    if (credit) {
      setEditingCreditId(credit.id);
      setCreditKey(credit.key);
      setCreditCurrency(credit.currency);
      setCreditAmount(credit.amount != null ? String(credit.amount) : "");
      setCreditRate(credit.ratePercent != null ? String(credit.ratePercent) : "");
      setCreditEffective(String(credit.effectiveFrom).slice(0, 10));
      setCreditSource(credit.source ?? "");
    } else {
      setEditingCreditId(undefined);
      setCreditKey("ELDERLY");
      setCreditCurrency("USD");
      setCreditAmount("75");
      setCreditRate("");
      setCreditEffective(`${asOf}-01`);
      setCreditSource("");
    }
    setCreditOpen(true);
  };

  const openNecDrawer = (nec?: NecAgreement) => {
    if (nec) {
      setEditingNecId(nec.id);
      setNecCouncil(nec.councilName);
      setNecCurrency(nec.currency);
      setNecEmpRate(nec.employeeRatePercent != null ? String(nec.employeeRatePercent) : "");
      setNecEmpFixed(nec.employeeFixedAmount != null ? String(nec.employeeFixedAmount) : "");
      setNecEmprRate(nec.employerRatePercent != null ? String(nec.employerRatePercent) : "");
      setNecEmprFixed(nec.employerFixedAmount != null ? String(nec.employerFixedAmount) : "");
      setNecEffective(String(nec.effectiveFrom).slice(0, 10));
      setNecSource(nec.source ?? "");
      setNecActive(nec.isActive ?? true);
    } else {
      setEditingNecId(undefined);
      setNecCouncil("");
      setNecCurrency("USD");
      setNecEmpRate("");
      setNecEmpFixed("");
      setNecEmprRate("");
      setNecEmprFixed("");
      setNecEffective(`${asOf}-01`);
      setNecSource("");
      setNecActive(true);
    }
    setNecOpen(true);
  };

  const handlePrimaryAction = () => {
    if (tab === "paye") openPayeDrawer();
    else if (tab === "rates") openRateDrawer();
    else if (tab === "credits") openCreditDrawer();
    else openNecDrawer();
  };

  const primaryLabel =
    tab === "paye"
      ? "New PAYE table"
      : tab === "rates"
        ? "Add levy rate"
        : tab === "credits"
          ? "Add tax credit"
          : "Add NEC agreement";

  const selectedMonthLabel = React.useMemo(
    () => months.find((m) => m.value === asOf)?.label ?? asOf,
    [months, asOf],
  );

  const flattenedBands = React.useMemo<FlattenedBand[]>(() => {
    return (
      data?.payeTables.flatMap((table) =>
        table.bands.map((b) => ({
          ...b,
          tableId: table.id,
          table,
          currency: table.currency,
          cycle: table.cycle,
          source: table.source,
          isSeeded: table.isSeeded,
        })),
      ) ?? []
    );
  }, [data]);

  const filteredBands = React.useMemo(() => {
    let list = flattenedBands;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (b) =>
          b.currency.toLowerCase().includes(q) ||
          b.cycle.toLowerCase().includes(q) ||
          b.table.label.toLowerCase().includes(q),
      );
    }
    return list;
  }, [flattenedBands, search]);

  const filteredRates = React.useMemo(() => {
    let list = data?.rates ?? [];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (r) =>
          (RATE_LABELS[r.key] ?? r.key).toLowerCase().includes(q) ||
          (r.currency && r.currency.toLowerCase().includes(q)),
      );
    }
    return list;
  }, [data, search]);

  const filteredCredits = React.useMemo(() => {
    let list = data?.credits ?? [];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((c) => (CREDIT_LABELS[c.key] ?? c.key).toLowerCase().includes(q));
    }
    return list;
  }, [data, search]);

  const filteredNec = React.useMemo(() => {
    let list = data?.necAgreements ?? [];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((n) => n.councilName.toLowerCase().includes(q));
    }
    return list;
  }, [data, search]);

  const handleExportCsv = () => {
    if (tab === "paye") {
      downloadCsv(
        `paye-tax-bands-${asOf}.csv`,
        ["Currency", "Cycle", "Taxable Gross Range", "Rate %", "Deduction Amount", "Seeded"],
        filteredBands.map((b) => [
          b.currency,
          b.cycle,
          band(b),
          `${Number(b.ratePercent).toFixed(2)}%`,
          b.deductAmount,
          b.isSeeded ? "Yes" : "No",
        ]),
      );
    } else if (tab === "rates") {
      downloadCsv(
        `statutory-rates-${asOf}.csv`,
        ["Levy/Contribution", "Currency", "Rate %", "Ceiling", "Charged On", "Effective From"],
        filteredRates.map((r) => [
          RATE_LABELS[r.key] ?? r.key,
          r.currency || "Any",
          `${Number(r.ratePercent).toFixed(2)}%`,
          r.ceilingAmount || "None",
          RATE_BASIS[r.key] || "",
          r.effectiveFrom ? String(r.effectiveFrom).slice(0, 10) : "",
        ]),
      );
    } else if (tab === "credits") {
      downloadCsv(
        `tax-credits-${asOf}.csv`,
        ["Credit Name", "Currency", "Worth", "Effective From"],
        filteredCredits.map((c) => [
          CREDIT_LABELS[c.key] ?? c.key,
          c.currency,
          c.ratePercent ? `${Number(c.ratePercent).toFixed(2)}%` : String(c.amount ?? 0),
          c.effectiveFrom ? String(c.effectiveFrom).slice(0, 10) : "",
        ]),
      );
    } else {
      downloadCsv(
        `nec-agreements-${asOf}.csv`,
        ["Council Name", "Currency", "Employee Share", "Employer Share", "Effective From"],
        filteredNec.map((n) => [
          n.councilName,
          n.currency,
          n.employeeRatePercent ? `${n.employeeRatePercent}%` : String(n.employeeFixedAmount ?? 0),
          n.employerRatePercent ? `${n.employerRatePercent}%` : String(n.employerFixedAmount ?? 0),
          n.effectiveFrom ? String(n.effectiveFrom).slice(0, 10) : "",
        ]),
      );
    }
  };

  const payeColumns: Array<WsColumn<FlattenedBand>> = [
    {
      key: "currency",
      head: "Table",
      cell: (b) => `${b.currency} ${b.cycle.toLowerCase()}`,
    },
    {
      key: "range",
      head: "Taxable gross",
      cell: (b) => <span className="mono">{band(b)}</span>,
    },
    {
      key: "rate",
      head: "Rate",
      right: true,
      className: "mono",
      cell: (b) => `${Number(b.ratePercent).toFixed(2)}%`,
    },
    {
      key: "deduct",
      head: "Deduct",
      right: true,
      cell: (b) => <Amt value={parseFloat(b.deductAmount)} currency={b.currency} />,
    },
    {
      key: "seeded",
      head: "Source",
      cell: (b) =>
        b.isSeeded ? <St tone="draft">Starting value</St> : <St tone="done">In force</St>,
    },
  ];

  const rateColumns: Array<WsColumn<StatutoryRate>> = [
    {
      key: "name",
      head: "Levy",
      cell: (r) => (
        <>
          {RATE_LABELS[r.key] ?? r.key}
          {RATE_BASIS[r.key] ? <span className="muted"> {RATE_BASIS[r.key]}</span> : null}
        </>
      ),
    },
    {
      key: "currency",
      head: "Currency",
      className: "muted mono",
      cell: (r) => r.currency || "Any",
    },
    {
      key: "rate",
      head: "Rate",
      right: true,
      className: "mono",
      cell: (r) => `${Number(r.ratePercent).toFixed(2)}%`,
    },
    {
      key: "ceiling",
      head: "Monthly cap",
      right: true,
      cell: (r) =>
        r.ceilingAmount ? (
          <Amt value={parseFloat(r.ceilingAmount)} currency={r.currency || "USD"} />
        ) : (
          <None />
        ),
    },
    {
      key: "status",
      head: "Status",
      cell: (r) =>
        r.isSeeded ? <St tone="draft">Starting value</St> : <St tone="done">In force</St>,
    },
  ];

  const creditColumns: Array<WsColumn<TaxCredit>> = [
    {
      key: "name",
      head: "Credit",
      cell: (c) => CREDIT_LABELS[c.key] ?? c.key,
    },
    {
      key: "currency",
      head: "Currency",
      className: "muted mono",
      cell: (c) => c.currency,
    },
    {
      key: "worth",
      head: "Allowance",
      right: true,
      cell: (c) =>
        c.ratePercent ? (
          <span className="mono">{Number(c.ratePercent).toFixed(2)}% of cost</span>
        ) : (
          <Amt value={parseFloat(c.amount ?? "0")} currency={c.currency} />
        ),
    },
    {
      key: "status",
      head: "Status",
      cell: (c) =>
        c.isSeeded ? <St tone="draft">Starting value</St> : <St tone="done">In force</St>,
    },
  ];

  const necColumns: Array<WsColumn<NecAgreement>> = [
    {
      key: "council",
      head: "Council",
      cell: (n) => n.councilName,
    },
    {
      key: "currency",
      head: "Currency",
      className: "muted mono",
      cell: (n) => n.currency,
    },
    {
      key: "employee",
      head: "Employee share",
      right: true,
      cell: (n) =>
        n.employeeRatePercent ? (
          <span className="mono">{Number(n.employeeRatePercent).toFixed(2)}%</span>
        ) : (
          <Amt value={parseFloat(n.employeeFixedAmount ?? "0")} currency={n.currency} />
        ),
    },
    {
      key: "employer",
      head: "Employer share",
      right: true,
      cell: (n) =>
        n.employerRatePercent ? (
          <span className="mono">{Number(n.employerRatePercent).toFixed(2)}%</span>
        ) : (
          <Amt value={parseFloat(n.employerFixedAmount ?? "0")} currency={n.currency} />
        ),
    },
  ];

  const workspaceBody = (
    <BkPage screen="statutory-tables" scroll={false}>
      <BkFinding
        fact={
          data?.seededCount
            ? `${data.seededCount} ${data.seededCount === 1 ? "table uses" : "tables use"} starting values.`
            : `Rates for ${selectedMonthLabel}.`
        }
        rest={canConfigure ? "Click any row to edit its rates or bands." : undefined}
      />

      {data && data.seededCount > 0 ? (
        <BkNote tone="warn" icon="warn">
          <b>Starting values.</b> Check them against the current gazette for {selectedMonthLabel} and
          click any row to update.
        </BkNote>
      ) : null}

      <BkTabs
        label="Statutory views"
        value={tab}
        onChange={(next) => setTab(next as TabView)}
        items={[
          { value: "paye", label: "PAYE", count: flattenedBands.length, icon: "docs" },
          { value: "rates", label: "Levies", count: data?.rates.length ?? 0, icon: "figure" },
          { value: "credits", label: "Tax credits", count: data?.credits.length ?? 0, icon: "payments" },
          { value: "nec", label: "NEC", count: data?.necAgreements.length ?? 0, icon: "users" },
        ]}
      />

      <BkTools
        find="Search rates"
        query={search}
        onFind={setSearch}
        count={
          tab === "paye"
            ? filteredBands.length
            : tab === "rates"
              ? filteredRates.length
              : tab === "credits"
                ? filteredCredits.length
                : filteredNec.length
        }
        filters={
          <BkFilter
            label="Month"
            value={selectedMonthLabel}
            items={months.map((m) => ({
              key: m.value,
              label: m.label,
              checked: asOf === m.value,
              onSelect: () => setAsOf(m.value),
            }))}
          />
        }
        end={<BkQuietTools onExport={handleExportCsv} />}
      />

      <BkScroll>
        {query.isLoading ? (
          <BooksLoading />
        ) : query.isError ? (
          <BooksError
            what="The tax tables"
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : tab === "paye" ? (
          <Worksheet
            label="PAYE progressive bands"
            rows={filteredBands}
            rowKey={(b) => `${b.tableId}-${b.lowerBound}`}
            columns={payeColumns}
            onOpen={canConfigure ? (row) => openPayeDrawer(row.table) : undefined}
            empty={<BkEmpty>No PAYE bands this month.</BkEmpty>}
          />
        ) : tab === "rates" ? (
          <Worksheet
            label="statutory levies"
            rows={filteredRates}
            rowKey={(r) => r.id}
            columns={rateColumns}
            onOpen={canConfigure ? (row) => openRateDrawer(row) : undefined}
            empty={<BkEmpty>No levies this month.</BkEmpty>}
          />
        ) : tab === "credits" ? (
          <Worksheet
            label="tax credits"
            rows={filteredCredits}
            rowKey={(c) => c.id}
            columns={creditColumns}
            onOpen={canConfigure ? (row) => openCreditDrawer(row) : undefined}
            empty={<BkEmpty>No credits this month.</BkEmpty>}
          />
        ) : (
          <Worksheet
            label="NEC council agreements"
            rows={filteredNec}
            rowKey={(n) => n.id}
            columns={necColumns}
            onOpen={canConfigure ? (row) => openNecDrawer(row) : undefined}
            empty={<BkEmpty>No NEC agreements configured.</BkEmpty>}
          />
        )}
      </BkScroll>
    </BkPage>
  );

  const drawers = (
    <>
      {/* PAYE Table & Bands Drawer */}
      <Drawer
        open={payeOpen}
        onOpenChange={setPayeOpen}
        title={editingPayeId ? `Edit PAYE table (${payeCurrency})` : "New PAYE table"}
        sub="Configure progressive tax bands and deduction amounts."
        width={620}
        footer={
          <>
            <Button onClick={() => setPayeOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={saveMutation.isPending}
              disabled={!payeLabel.trim() || payeBands.length === 0 || saveMutation.isPending}
              onClick={() =>
                saveMutation.mutate({
                  kind: "paye",
                  id: editingPayeId,
                  currency: payeCurrency,
                  cycle: payeCycle,
                  label: payeLabel.trim(),
                  effectiveFrom: payeEffective,
                  source: payeSource.trim() || null,
                  bands: payeBands.map((b) => ({
                    lowerBound: Number(b.lowerBound) || 0,
                    upperBound: b.upperBound.trim() === "" ? null : Number(b.upperBound),
                    ratePercent: Number(b.ratePercent) || 0,
                    deductAmount: Number(b.deductAmount) || 0,
                  })),
                })
              }
            >
              Save PAYE table
            </Button>
          </>
        }
      >
        <DrawerSection title="Table details">
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Field label="Table label" htmlFor="st-paye-label">
              <Input
                id="st-paye-label"
                placeholder="2026 monthly USD"
                value={payeLabel}
                onChange={(e) => setPayeLabel(e.target.value)}
              />
            </Field>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
              <Field label="Currency" htmlFor="st-paye-curr">
                <Select
                  id="st-paye-curr"
                  value={payeCurrency}
                  onChange={(e) => setPayeCurrency(e.target.value)}
                >
                  <option value="USD">USD</option>
                  <option value="ZWG">ZWG (ZiG)</option>
                </Select>
              </Field>
              <Field label="Cycle" htmlFor="st-paye-cycle">
                <Select
                  id="st-paye-cycle"
                  value={payeCycle}
                  onChange={(e) => setPayeCycle(e.target.value as "MONTHLY" | "FORTNIGHTLY")}
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="FORTNIGHTLY">Fortnightly</option>
                </Select>
              </Field>
              <Field label="Effective from" htmlFor="st-paye-eff">
                <Input
                  id="st-paye-eff"
                  type="date"
                  value={payeEffective}
                  onChange={(e) => setPayeEffective(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Gazette / circular reference" htmlFor="st-paye-src" optional>
              <Input
                id="st-paye-src"
                placeholder="e.g. ZIMRA Finance Act 2026"
                value={payeSource}
                onChange={(e) => setPayeSource(e.target.value)}
              />
            </Field>
          </div>
        </DrawerSection>

        <DrawerSection title="Progressive bands">
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {payeBands.map((b, idx) => (
              <div
                key={idx}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr 84px 100px auto",
                  gap: 8,
                  alignItems: "end",
                }}
              >
                <Field label={idx === 0 ? "From" : ""}>
                  <Input
                    inputMode="decimal"
                    className="font-mono"
                    value={b.lowerBound}
                    onChange={(e) => {
                      const next = [...payeBands];
                      next[idx] = { ...b, lowerBound: e.target.value };
                      setPayeBands(next);
                    }}
                  />
                </Field>
                <Field label={idx === 0 ? "To (blank = ∞)" : ""}>
                  <Input
                    inputMode="decimal"
                    className="font-mono"
                    placeholder="No cap"
                    value={b.upperBound}
                    onChange={(e) => {
                      const next = [...payeBands];
                      next[idx] = { ...b, upperBound: e.target.value };
                      setPayeBands(next);
                    }}
                  />
                </Field>
                <Field label={idx === 0 ? "Rate %" : ""}>
                  <Input
                    inputMode="decimal"
                    className="font-mono"
                    value={b.ratePercent}
                    onChange={(e) => {
                      const next = [...payeBands];
                      next[idx] = { ...b, ratePercent: e.target.value };
                      setPayeBands(next);
                    }}
                  />
                </Field>
                <Field label={idx === 0 ? "Deduct" : ""}>
                  <Input
                    inputMode="decimal"
                    className="font-mono"
                    value={b.deductAmount}
                    onChange={(e) => {
                      const next = [...payeBands];
                      next[idx] = { ...b, deductAmount: e.target.value };
                      setPayeBands(next);
                    }}
                  />
                </Field>
                <Button
                  variant="quiet"
                  disabled={payeBands.length <= 1}
                  onClick={() => setPayeBands(payeBands.filter((_, i) => i !== idx))}
                >
                  Remove
                </Button>
              </div>
            ))}
            <div>
              <Button
                variant="quiet"
                icon="plus"
                onClick={() =>
                  setPayeBands([
                    ...payeBands,
                    { lowerBound: "", upperBound: "", ratePercent: "", deductAmount: "0" },
                  ])
                }
              >
                Add band
              </Button>
            </div>
          </div>
        </DrawerSection>
      </Drawer>

      {/* Statutory Rate Drawer */}
      <Drawer
        open={rateOpen}
        onOpenChange={setRateOpen}
        title={editingRateId ? "Edit statutory levy" : "Add statutory levy"}
        sub="Configure percentage rate and insurable earnings cap."
        footer={
          <>
            <Button onClick={() => setRateOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={saveMutation.isPending}
              disabled={saveMutation.isPending}
              onClick={() =>
                saveMutation.mutate({
                  kind: "rate",
                  id: editingRateId,
                  key: rateKey,
                  currency: rateCurrency || null,
                  ratePercent: Number(ratePercent) || 0,
                  ceilingAmount: rateCeiling.trim() === "" ? null : Number(rateCeiling),
                  floorAmount: rateFloor.trim() === "" ? null : Number(rateFloor),
                  effectiveFrom: rateEffective,
                  source: rateSource.trim() || null,
                })
              }
            >
              Save levy
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "16px 24px" }}>
          <Field label="Statutory levy" htmlFor="st-rate-key">
            <Select
              id="st-rate-key"
              value={rateKey}
              onChange={(e) => setRateKey(e.target.value)}
            >
              <option value="AIDS_LEVY">National AIDS Trust Fund (AIDS Levy)</option>
              <option value="NSSA_POBS_EMPLOYEE">NSSA Pension — employee share</option>
              <option value="NSSA_POBS_EMPLOYER">NSSA Pension — employer share</option>
              <option value="NSSA_APWCS">NSSA APWCS (employer)</option>
              <option value="ZIMDEF">ZIMDEF training levy</option>
              <option value="STANDARDS_DEVELOPMENT_LEVY">Standards Development Levy (SDL)</option>
              <option value="BONUS_EXEMPTION">Annual bonus tax-free threshold</option>
            </Select>
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Currency" htmlFor="st-rate-curr" help="Blank applies to all currencies.">
              <Select
                id="st-rate-curr"
                value={rateCurrency}
                onChange={(e) => setRateCurrency(e.target.value)}
              >
                <option value="">All currencies</option>
                <option value="USD">USD</option>
                <option value="ZWG">ZWG</option>
              </Select>
            </Field>
            <Field label="Rate (%)" htmlFor="st-rate-pct">
              <Input
                id="st-rate-pct"
                inputMode="decimal"
                className="font-mono"
                value={ratePercent}
                onChange={(e) => setRatePercent(e.target.value)}
              />
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Monthly ceiling" htmlFor="st-rate-cap" optional>
              <Input
                id="st-rate-cap"
                inputMode="decimal"
                className="font-mono"
                placeholder="No cap"
                value={rateCeiling}
                onChange={(e) => setRateCeiling(e.target.value)}
              />
            </Field>
            <Field label="Monthly floor" htmlFor="st-rate-floor" optional>
              <Input
                id="st-rate-floor"
                inputMode="decimal"
                className="font-mono"
                placeholder="None"
                value={rateFloor}
                onChange={(e) => setRateFloor(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Effective from" htmlFor="st-rate-eff">
            <Input
              id="st-rate-eff"
              type="date"
              value={rateEffective}
              onChange={(e) => setRateEffective(e.target.value)}
            />
          </Field>
          <Field label="Source / gazette reference" htmlFor="st-rate-src" optional>
            <Input
              id="st-rate-src"
              placeholder="e.g. SI 2026 NSSA ceiling notice"
              value={rateSource}
              onChange={(e) => setRateSource(e.target.value)}
            />
          </Field>
        </div>
      </Drawer>

      {/* Tax Credit Drawer */}
      <Drawer
        open={creditOpen}
        onOpenChange={setCreditOpen}
        title={editingCreditId ? "Edit tax credit" : "Add tax credit"}
        sub="Configure flat monthly amount or percentage credit."
        footer={
          <>
            <Button onClick={() => setCreditOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={saveMutation.isPending}
              disabled={saveMutation.isPending}
              onClick={() =>
                saveMutation.mutate({
                  kind: "credit",
                  id: editingCreditId,
                  key: creditKey,
                  currency: creditCurrency,
                  amount: creditAmount.trim() === "" ? null : Number(creditAmount),
                  ratePercent: creditRate.trim() === "" ? null : Number(creditRate),
                  effectiveFrom: creditEffective,
                  source: creditSource.trim() || null,
                })
              }
            >
              Save credit
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "16px 24px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 12 }}>
            <Field label="Credit type" htmlFor="st-cr-key">
              <Select
                id="st-cr-key"
                value={creditKey}
                onChange={(e) => setCreditKey(e.target.value)}
              >
                <option value="ELDERLY">Elderly person credit (age 55+)</option>
                <option value="DISABILITY">Disabled / blind person credit</option>
                <option value="MEDICAL_AID">Medical aid & expenses credit</option>
              </Select>
            </Field>
            <Field label="Currency" htmlFor="st-cr-curr">
              <Select
                id="st-cr-curr"
                value={creditCurrency}
                onChange={(e) => setCreditCurrency(e.target.value)}
              >
                <option value="USD">USD</option>
                <option value="ZWG">ZWG</option>
              </Select>
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Flat monthly amount" htmlFor="st-cr-amt" optional>
              <Input
                id="st-cr-amt"
                inputMode="decimal"
                className="font-mono"
                placeholder="e.g. 75"
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
              />
            </Field>
            <Field label="Or percentage (%)" htmlFor="st-cr-pct" optional>
              <Input
                id="st-cr-pct"
                inputMode="decimal"
                className="font-mono"
                placeholder="e.g. 50"
                value={creditRate}
                onChange={(e) => setCreditRate(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Effective from" htmlFor="st-cr-eff">
            <Input
              id="st-cr-eff"
              type="date"
              value={creditEffective}
              onChange={(e) => setCreditEffective(e.target.value)}
            />
          </Field>
          <Field label="Source / gazette reference" htmlFor="st-cr-src" optional>
            <Input
              id="st-cr-src"
              value={creditSource}
              onChange={(e) => setCreditSource(e.target.value)}
            />
          </Field>
        </div>
      </Drawer>

      {/* NEC Agreement Drawer */}
      <Drawer
        open={necOpen}
        onOpenChange={setNecOpen}
        title={editingNecId ? "Edit NEC agreement" : "Add NEC agreement"}
        sub="Industry council dues shared between employee and employer."
        footer={
          <>
            <Button onClick={() => setNecOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={saveMutation.isPending}
              disabled={!necCouncil.trim() || saveMutation.isPending}
              onClick={() =>
                saveMutation.mutate({
                  kind: "nec",
                  id: editingNecId,
                  councilName: necCouncil.trim(),
                  currency: necCurrency,
                  employeeRatePercent: necEmpRate.trim() === "" ? null : Number(necEmpRate),
                  employeeFixedAmount: necEmpFixed.trim() === "" ? null : Number(necEmpFixed),
                  employerRatePercent: necEmprRate.trim() === "" ? null : Number(necEmprRate),
                  employerFixedAmount: necEmprFixed.trim() === "" ? null : Number(necEmprFixed),
                  effectiveFrom: necEffective,
                  source: necSource.trim() || null,
                  isActive: necActive,
                })
              }
            >
              Save NEC agreement
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "16px 24px" }}>
          <Field label="Council name" htmlFor="st-nec-name">
            <Input
              id="st-nec-name"
              placeholder="e.g. NEC for the Commercial Sectors of Zimbabwe"
              value={necCouncil}
              onChange={(e) => setNecCouncil(e.target.value)}
            />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 12 }}>
            <Field label="Currency" htmlFor="st-nec-curr">
              <Select
                id="st-nec-curr"
                value={necCurrency}
                onChange={(e) => setNecCurrency(e.target.value)}
              >
                <option value="USD">USD</option>
                <option value="ZWG">ZWG</option>
              </Select>
            </Field>
            <Field label="Effective from" htmlFor="st-nec-eff">
              <Input
                id="st-nec-eff"
                type="date"
                value={necEffective}
                onChange={(e) => setNecEffective(e.target.value)}
              />
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Employee rate (%)" htmlFor="st-nec-er" optional>
              <Input
                id="st-nec-er"
                inputMode="decimal"
                className="font-mono"
                value={necEmpRate}
                onChange={(e) => setNecEmpRate(e.target.value)}
              />
            </Field>
            <Field label="Or employee fixed" htmlFor="st-nec-ef" optional>
              <Input
                id="st-nec-ef"
                inputMode="decimal"
                className="font-mono"
                value={necEmpFixed}
                onChange={(e) => setNecEmpFixed(e.target.value)}
              />
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Employer rate (%)" htmlFor="st-nec-rr" optional>
              <Input
                id="st-nec-rr"
                inputMode="decimal"
                className="font-mono"
                value={necEmprRate}
                onChange={(e) => setNecEmprRate(e.target.value)}
              />
            </Field>
            <Field label="Or employer fixed" htmlFor="st-nec-rf" optional>
              <Input
                id="st-nec-rf"
                inputMode="decimal"
                className="font-mono"
                value={necEmprFixed}
                onChange={(e) => setNecEmprFixed(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Source / CBA reference" htmlFor="st-nec-src" optional>
            <Input
              id="st-nec-src"
              value={necSource}
              onChange={(e) => setNecSource(e.target.value)}
            />
          </Field>
          {editingNecId ? (
            <Switch checked={necActive} onCheckedChange={setNecActive} label="Agreement in force" />
          ) : null}
        </div>
      </Drawer>
    </>
  );

  if (embedded) {
    return (
      <>
        <KitPage
          title="Statutory tables"
          mark={<Icon name="vat" />}
          flush
          actions={
            canConfigure ? (
              <Button variant="primary" icon="plus" shortcut="N" onClick={handlePrimaryAction}>
                {primaryLabel}
              </Button>
            ) : null
          }
        >
          {workspaceBody}
        </KitPage>
        {drawers}
      </>
    );
  }

  return (
    <>
      <PayrollShell
        activeTab="statutory-returns"
        title="Tax tables"
        primary={
          canConfigure
            ? {
                label: primaryLabel,
                icon: "plus",
                shortcut: "N",
                onClick: handlePrimaryAction,
              }
            : {
                label: "Export",
                icon: "export",
                shortcut: "E",
                onClick: handleExportCsv,
              }
        }
      >
        {workspaceBody}
      </PayrollShell>
      {drawers}
    </>
  );
}
