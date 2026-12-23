"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BkQuietTools, downloadCsv } from "@/components/books/bk-list";
import { BooksLoading } from "@/components/books/books-state";
import {
  BkEmpty,
  BkFilter,
  BkFinding,
  BkPage,
  BkPager,
  BkScroll,
  BkTools,
  None,
  St,
  Worksheet,
  type WsColumn,
} from "@/components/books/ui";
import { Button, Check, Drawer, Field, Input, Select } from "@/components/core";
import { PeopleShell } from "@/components/people/people-shell";
import { useToast } from "@/components/ui/use-toast";
import { fetchSites, type Site } from "@/lib/api";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { shortDay } from "@/lib/books/format";

type HolidayRow = {
  id: string;
  name: string;
  date: string;
  isPaid: boolean;
  doublePayIfWorked: boolean;
  siteId: string | null;
};

export function HolidaysContent({
  embedded = false,
  addTrigger = 0,
}: {
  embedded?: boolean;
  addTrigger?: number;
} = {}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = React.useState<number>(currentYear);
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const pageSize = 20;

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<HolidayRow | null>(null);
  const [name, setName] = React.useState("");
  const [date, setDate] = React.useState("");
  const [isPaid, setIsPaid] = React.useState(true);
  const [doublePay, setDoublePay] = React.useState(false);
  const [siteId, setSiteId] = React.useState("");

  const openNew = React.useCallback(() => {
    setEditing(null);
    setName("");
    setDate("");
    setIsPaid(true);
    setDoublePay(false);
    setSiteId("");
    setDrawerOpen(true);
  }, []);

  React.useEffect(() => {
    if (addTrigger > 0) openNew();
  }, [addTrigger, openNew]);

  const openEdit = (row: HolidayRow) => {
    setEditing(row);
    setName(row.name);
    setDate(row.date.slice(0, 10));
    setIsPaid(row.isPaid);
    setDoublePay(row.doublePayIfWorked);
    setSiteId(row.siteId ?? "");
    setDrawerOpen(true);
  };

  const holidaysQuery = useQuery({
    queryKey: ["people", "holidays", selectedYear],
    queryFn: () =>
      fetchJson<{ holidays: HolidayRow[] }>(`/api/people/leave/holidays?year=${selectedYear}`),
  });
  const sites = useQuery({ queryKey: ["sites"], queryFn: () => fetchSites() }).data ?? [];
  const siteName = (id: string | null) => sites.find((site: Site) => site.id === id)?.name;

  const holidays = React.useMemo(() => holidaysQuery.data?.holidays ?? [], [holidaysQuery.data]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? holidays.filter((h) => h.name.toLowerCase().includes(q) || h.date.includes(q))
      : holidays;
  }, [holidays, search]);

  const totalRows = filtered.length;
  const pageRows = React.useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page],
  );

  const saveHoliday = useMutation({
    mutationFn: () =>
      editing
        ? fetchJson("/api/people/leave/holidays", {
            method: "PATCH",
            body: JSON.stringify({
              id: editing.id,
              name: name.trim(),
              date,
              isPaid,
              doublePayIfWorked: doublePay,
              siteId: siteId || null,
            }),
          })
        : fetchJson("/api/people/leave/holidays", {
            method: "POST",
            body: JSON.stringify({
              name: name.trim(),
              date,
              isPaid,
              doublePayIfWorked: doublePay,
              siteId: siteId || null,
            }),
          }),
    onSuccess: () => {
      toast({ title: editing ? "Holiday updated" : "Holiday added", variant: "success" });
      setDrawerOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["people", "holidays"] });
    },
    onError: (err) => toast({ title: getApiErrorMessage(err), variant: "destructive" }),
  });

  const deleteHoliday = useMutation({
    mutationFn: (id: string) =>
      fetchJson(`/api/people/leave/holidays?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast({ title: "Holiday removed", variant: "success" });
      setDrawerOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["people", "holidays"] });
    },
    onError: (err) => toast({ title: getApiErrorMessage(err), variant: "destructive" }),
  });

  const handleExport = () => {
    downloadCsv(
      `public-holidays-${selectedYear}.csv`,
      ["Holiday", "Date", "Paid", "Double pay if worked", "Site"],
      filtered.map((h) => [
        h.name,
        h.date.slice(0, 10),
        h.isPaid ? "Yes" : "No",
        h.doublePayIfWorked ? "Yes" : "No",
        siteName(h.siteId) ?? "All sites",
      ]),
    );
  };

  const columns: Array<WsColumn<HolidayRow>> = [
    { key: "name", head: "Holiday", cell: (h) => h.name },
    { key: "date", head: "Date", className: "mono", cell: (h) => shortDay(h.date.slice(0, 10)) },
    {
      key: "paid",
      head: "Pay",
      cell: (h) => <St tone={h.isPaid ? "done" : "void"}>{h.isPaid ? "Paid" : "Unpaid"}</St>,
    },
    {
      key: "double",
      head: "Double pay if worked",
      className: "muted",
      cell: (h) => (h.doublePayIfWorked ? "Yes" : <None />),
    },
    {
      key: "site",
      head: "Site",
      className: "muted",
      cell: (h) => siteName(h.siteId) ?? "All sites",
    },
  ];

  const inner = (
    <>
      {!embedded ? (
        <BkFinding
          fact={`${holidays.length} public ${holidays.length === 1 ? "holiday" : "holidays"} in ${selectedYear}.`}
          rest="Click any holiday to edit or remove it."
        />
      ) : null}

      <BkTools
        find="Search holidays"
        query={search}
        onFind={(q) => {
          setSearch(q);
          setPage(1);
        }}
        count={totalRows}
        filters={
          <BkFilter
            label="Year"
            value={String(selectedYear)}
            items={[currentYear - 1, currentYear, currentYear + 1].map((yr) => ({
              key: String(yr),
              label: String(yr),
              checked: selectedYear === yr,
              onSelect: () => {
                setSelectedYear(yr);
                setPage(1);
              },
            }))}
          />
        }
        end={<BkQuietTools onExport={handleExport} />}
      />

      <BkScroll>
        <Worksheet
          label="public holidays"
          rows={pageRows}
          rowKey={(h) => h.id}
          columns={columns}
          onOpen={openEdit}
          empty={
            holidaysQuery.isLoading ? (
              <BooksLoading />
            ) : (
              <BkEmpty action={<Button onClick={openNew}>Add a holiday</Button>}>
                No holidays in {selectedYear}.
              </BkEmpty>
            )
          }
        />
      </BkScroll>

      <BkPager page={page} size={pageSize} total={totalRows} onPage={setPage} />

      <Drawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title={editing ? `Edit ${editing.name}` : "Add a holiday"}
        footer={
          <>
            {editing ? (
              <Button
                variant="danger"
                busy={deleteHoliday.isPending}
                onClick={() => deleteHoliday.mutate(editing.id)}
              >
                Remove
              </Button>
            ) : null}
            <Button onClick={() => setDrawerOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={saveHoliday.isPending}
              disabled={!name.trim() || !date || saveHoliday.isPending}
              onClick={() => saveHoliday.mutate()}
            >
              {editing ? "Save changes" : "Add holiday"}
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "16px 24px" }}>
          <Field label="Name" htmlFor="hol-name">
            <Input
              id="hol-name"
              placeholder="Independence Day"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <div className="field-row">
            <Field label="Date" htmlFor="hol-date">
              <Input
                id="hol-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field label="Site" htmlFor="hol-site" optional>
              <Select id="hol-site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                <option value="">All sites</option>
                {sites.map((site: Site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Check checked={isPaid} onCheckedChange={setIsPaid} label="Paid day off" />
          <Check
            checked={doublePay}
            onCheckedChange={setDoublePay}
            label="Double pay if worked"
          />
        </div>
      </Drawer>
    </>
  );

  if (embedded) {
    return inner;
  }

  return (
    <PeopleShell
      activeTab="holidays"
      title="Public holidays"
      primary={{ label: "Add a holiday", icon: "plus", shortcut: "N", onClick: openNew }}
    >
      <BkPage screen="leave" scroll={false}>
        {inner}
      </BkPage>
    </PeopleShell>
  );
}
