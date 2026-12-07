import { fetchJson } from "@/lib/api-client";
import { MILL_GROUPS, type MillGroupCode } from "@/lib/milling/access/groups";
import type { MillMemberRow } from "@/lib/milling/access/membership";
import type { SheetKind } from "@/lib/workspace/sheet-kind";

import { idOf, labels, type Choice } from "./choices";

/** Put one person in exactly the mill groups ticked; each group says what it lets them do. */
const personGroups: SheetKind = {
  title: (_ctx, values) => (values._name ? `Groups for ${String(values._name)}` : "Groups"),
  sub: (_ctx, values) => (values._everything ? "An owner or manager may do everything at the mill; groups still say who is asked to decide." : "Tick each group this person works in. One person may hold several."),
  cur: "US$",
  load: async (ctx) => {
    const data = await fetchJson<{ members: MillMemberRow[] }>("/api/milling/groups");
    const member = data.members.find((row) => row.userId === ctx.id);
    return {
      _name: member?.name ?? "",
      _everything: member ? member.role === "SUPERADMIN" || member.role === "MANAGER" : false,
      ...Object.fromEntries(MILL_GROUPS.map((group) => [group.code, member?.groups.includes(group.code) ?? false])),
    };
  },
  sections: [
    {
      fields: MILL_GROUPS.map((group) => ({ id: group.code, t: "toggle" as const, l: group.name, h: group.description, opt: true, optQuiet: true })),
    },
  ],
  note: "",
  primary: "Save",
  done: () => "Groups saved",
  submit: (values, ctx) => ({
    method: "PUT",
    url: "/api/milling/groups",
    body: { userId: ctx.id, groups: MILL_GROUPS.filter((group) => values[group.code] === true).map((group) => group.code as MillGroupCode) },
  }),
  invalidate: [["list"], ["milling"]],
  requires: [["ext:milling", "settings.manage"]],
};

/**
 * The owner adds a person: name, email, a temporary password and the groups
 * they work in. Their sign-in role follows the groups (lib/milling/access/people.ts).
 */
const personNew: SheetKind = {
  title: "Add a person",
  sub: "They sign in with this email and password, and land on their own work. Tick what they do at the mill: one person may do several.",
  cur: "US$",
  load: async () => {
    const people = await fetchJson<{ employees: Array<{ id: string; name: string; employeeId: string; jobTitle: string | null; hasLogin: boolean }> }>("/api/milling/people");
    const _employee: Choice[] = people.employees.filter((employee) => !employee.hasLogin).map((employee) => ({ id: employee.id, label: `${employee.name} · ${employee.jobTitle ?? employee.employeeId}` }));
    return { _employee, employee: "None" };
  },
  sections: [
    {
      fields: [
        { id: "employee", t: "text", l: "Existing employee", o: (values) => labels(values, "employee", true), opt: true, optQuiet: true, h: "Pick an HR employee to give them a sign-in; their name is used if you leave the name blank." },
        { id: "name", t: "text", l: "Full name", opt: true, optQuiet: true, h: "Blank uses the employee's name." },
        { id: "email", t: "text", l: "Email", half: true, needed: "Enter their email: it is how they sign in." },
        { id: "password", t: "text", l: "Temporary password", half: true, mono: true, needed: "Enter a temporary password, at least 8 characters.", h: "They change it after signing in." },
      ],
    },
    {
      title: "What they do",
      fields: MILL_GROUPS.map((group) => ({ id: group.code, t: "toggle" as const, l: group.name, h: group.description, opt: true, optQuiet: true })),
    },
  ],
  note: (values) => (MILL_GROUPS.some((group) => values[group.code] === true) ? "" : "Tick at least one group."),
  primary: "Add person",
  primaryDisabled: (values) => !MILL_GROUPS.some((group) => values[group.code] === true),
  done: (result) => `${String((result as { name?: string } | null)?.name ?? "Person")} added`,
  submit: (values) => ({
    method: "POST",
    url: "/api/milling/people",
    body: {
      name: String(values.name ?? "").trim(),
      employeeId: idOf(values, "employee"),
      email: String(values.email ?? "").trim(),
      password: String(values.password ?? ""),
      groups: MILL_GROUPS.filter((group) => values[group.code] === true).map((group) => group.code as MillGroupCode),
    },
  }),
  invalidate: [["list"], ["milling"]],
  requires: [["ext:milling", "settings.manage"]],
};

export const GROUP_SHEETS: Record<string, SheetKind> = { "mill-person-groups": personGroups, "mill-person-new": personNew };
