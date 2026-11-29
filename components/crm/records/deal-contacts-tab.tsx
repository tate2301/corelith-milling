"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { DotsThree, Mail, Phone, Trash2, UserPlus } from "@/lib/icons";

import { EntityLink } from "@/components/records/entity-link";
import { TabGroupRow, TabHeading } from "@/components/records/tab-page";
import { Face } from "./feed-social";
import { RecordPicker, type PickedRecord } from "./record-picker";

const ROLES = [
  { value: "PRIMARY", label: "Primary contact" },
  { value: "DECISION_MAKER", label: "Decision maker" },
  { value: "FINANCE", label: "Finance" },
  { value: "SITE", label: "Site contact" },
  { value: "TECHNICAL", label: "Technical" },
  { value: "INFLUENCER", label: "Influencer" },
  { value: "REFERRER", label: "Referrer" },
] as const;

const ROLE_LABEL: Record<string, string> = Object.fromEntries(
  ROLES.map((role) => [role.value, role.label]),
);

export type DealContact = {
  id: string;
  role: string;
  person: {
    id: string;
    fullName: string;
    jobTitle?: string | null;
    phone?: string | null;
    email?: string | null;
  };
};

/** Somebody on our side of the deal. */
export type DealTeamMember = { id: string; name: string | null; role: string; email?: string | null };

/**
 * The people on a deal, the customer's and ours, and the way to change who
 * they are.
 *
 * Deals gain a decision maker in week three and lose a site contact when
 * somebody leaves; that is the normal shape of the work, not an exception
 * worth a trip to an admin screen. Call and Email on a row open the record's
 * composer on that channel, which is where a contact is logged.
 */
export function DealContactsTab({
  dealId,
  contacts,
  team = [],
  companyName,
  onReach,
}: {
  dealId: string;
  contacts: DealContact[];
  team?: DealTeamMember[];
  companyName?: string | null;
  onReach?: (kind: "CALL" | "EMAIL") => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<PickedRecord | null>(null);
  const [role, setRole] = useState<string>("PRIMARY");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["crm", "deal", dealId] });

  const add = useMutation({
    mutationFn: () =>
      fetchJson(`/api/v2/crm/deals/${dealId}/contacts`, {
        method: "POST",
        body: JSON.stringify({ personId: picked?.id, role }),
      }),
    onSuccess: () => {
      setPicked(null);
      setRole("PRIMARY");
      setAdding(false);
      refresh();
      toast({ title: "Added to this deal" });
    },
    onError: (error) =>
      toast({
        title: "Could not add that person",
        description: getApiErrorMessage(error),
        variant: "destructive",
      }),
  });

  const remove = useMutation({
    mutationFn: (contactId: string) =>
      fetchJson(`/api/v2/crm/deals/${dealId}/contacts?contactId=${contactId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      refresh();
      toast({ title: "Removed from this deal" });
    },
    onError: (error) =>
      toast({
        title: "Could not remove that person",
        description: getApiErrorMessage(error),
        variant: "destructive",
      }),
  });

  const reach = (kind: "CALL" | "EMAIL", label: string) =>
    onReach ? (
      <button
        type="button"
        className="rec-ic-btn"
        aria-label={`${kind === "CALL" ? "Call" : "Email"} ${label}`}
        title={kind === "CALL" ? "Call" : "Email"}
        onClick={() => onReach(kind)}
      >
        {kind === "CALL" ? <Phone aria-hidden="true" /> : <Mail aria-hidden="true" />}
      </button>
    ) : null;

  return (
    <div>
      <TabHeading
        title="People"
        count={contacts.length + team.length}
        actions={
          <Popover open={adding} onOpenChange={setAdding}>
            <PopoverTrigger asChild>
              <Button size="sm" variant="primary">
                <UserPlus className="size-4" aria-hidden="true" />
                Add person
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 space-y-2 p-3">
              <p className="text-sm font-semibold">Add somebody from the customer</p>
              <RecordPicker value={picked} onChange={setPicked} types={["PERSON"]} placeholder="Search people" />
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" disabled={!picked || add.isPending} onClick={() => add.mutate()}>
                  Add
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        }
      />

      <div style={{ overflowX: "auto" }}>
        <table className="rec-tt" aria-label="People on this deal">
          <thead>
            <tr>
              <th>Person</th>
              <th>Role</th>
              <th className="is-wide">Phone</th>
              <th className="is-wide">Email</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            <TabGroupRow label="Customer" count={contacts.length} columns={5} />
            {contacts.map((contact) => (
              <tr key={contact.id} className="rec-row-in">
                <td>
                  <span className="rec-cellid">
                    <Face name={contact.person.fullName} size={28} />
                    <span className="rec-cellid-t">
                      <EntityLink href={`/crm/people/${contact.person.id}`} className="font-semibold">
                        {contact.person.fullName}
                      </EntityLink>
                      <span className="sub">{contact.person.jobTitle ?? companyName ?? "Customer"}</span>
                    </span>
                  </span>
                </td>
                <td>{ROLE_LABEL[contact.role] ?? contact.role}</td>
                <td className="is-mono is-wide">{contact.person.phone ?? "—"}</td>
                <td className="is-wide">{contact.person.email ?? <span className="is-muted">—</span>}</td>
                <td className="rec-tt-acts">
                  <span>
                    {reach("CALL", contact.person.fullName)}
                    {reach("EMAIL", contact.person.fullName)}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" className="rec-ic-btn" aria-label={`More for ${contact.person.fullName}`}>
                          <DotsThree aria-hidden="true" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {onReach ? (
                          <>
                            <DropdownMenuItem onClick={() => onReach("CALL")}>
                              <Phone className="size-4" aria-hidden="true" />
                              Call
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => onReach("EMAIL")}>
                              <Mail className="size-4" aria-hidden="true" />
                              Email
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                          </>
                        ) : null}
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={remove.isPending}
                          onClick={() => remove.mutate(contact.id)}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                          Remove from deal
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </span>
                </td>
              </tr>
            ))}
            {contacts.length === 0 ? (
              <tr>
                <td colSpan={5} className="is-muted">
                  Nobody from the customer is on this deal yet.
                </td>
              </tr>
            ) : null}
            {team.length > 0 ? (
              <>
                <TabGroupRow label="Team" count={team.length} columns={5} />
                {team.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <span className="rec-cellid">
                        <Face name={member.name} size={28} />
                        <span className="rec-cellid-t">
                          <EntityLink href={`/crm/reps/${member.id}`} className="font-semibold">
                            {member.name ?? "Unnamed"}
                          </EntityLink>
                        </span>
                      </span>
                    </td>
                    <td>{member.role}</td>
                    <td className="is-mono is-wide">—</td>
                    <td className="is-wide">{member.email ?? <span className="is-muted">—</span>}</td>
                    <td className="rec-tt-acts" />
                  </tr>
                ))}
              </>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
