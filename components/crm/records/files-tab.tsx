"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Alert } from "@corelithzw/react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { TabEmpty, TabHeading } from "@/components/records/tab-page";
import { Face } from "@/components/crm/records/feed-social";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import { formatFileSize } from "@/lib/crm/panels";
import type { FileOwnerKind } from "@/lib/crm/record-files";
import { ClientDate } from "@/components/ui/client-date";
import { DotsThree, Download, FileText, ImageFile as ImageIcon, Trash2, Upload } from "@/lib/icons";

type RecordFile = {
  id: string;
  name: string;
  url: string;
  size: number | null;
  contentType: string | null;
  note: string | null;
  createdAt: string;
  uploadedBy: { id: string; name: string | null } | null;
};

/**
 * The files that belong to this record.
 *
 * Quotes and invoices the system raised live in Documents; this is everything
 * that arrived from outside — the signed contract, the tax clearance, the
 * scan of a purchase order. Those used to live in whichever inbox received
 * them, which is a filing system with one member of staff.
 *
 * Uploading is two requests: the bytes go to blob storage first and the row
 * is written only once there is a url to write. The other order leaves a row
 * pointing at nothing, which reads as a file and opens as an error.
 */
export function FilesTab({
  owner,
  ownerId,
}: {
  owner: FileOwnerKind;
  ownerId: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const key = ["crm-record-files", owner, ownerId];

  const query = useQuery({
    queryKey: key,
    queryFn: () =>
      fetchJson<{ data: RecordFile[] }>(
        `/api/v2/crm/files?owner=${owner}&ownerId=${ownerId}`,
      ),
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      fetchJson(`/api/v2/crm/files?id=${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key });
      toast({ title: "File removed" });
    },
    onError: (error) =>
      toast({
        title: "Couldn't remove it",
        description: getApiErrorMessage(error),
        variant: "destructive",
      }),
  });

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const stored = await fetchJson<{ url: string; size?: number; contentType?: string }>(
        "/api/v2/crm/uploads",
        { method: "POST", body: form },
      );

      await fetchJson("/api/v2/crm/files", {
        method: "POST",
        body: JSON.stringify({
          owner,
          ownerId,
          name: file.name,
          url: stored.url,
          // The browser knows both; trust it over the server's guess at the
          // extension.
          size: file.size,
          contentType: file.type || null,
        }),
      });

      queryClient.invalidateQueries({ queryKey: key });
      toast({ title: "Attached", description: file.name });
    } catch (error) {
      toast({
        title: "Upload failed",
        description: getApiErrorMessage(error),
        variant: "destructive",
      });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const files = query.data?.data ?? [];
  const [dragging, setDragging] = useState(false);

  const uploadAll = async (list: FileList | File[]) => {
    for (const file of Array.from(list)) await upload(file);
  };

  const attach = (
    <Button size="sm" variant="primary" disabled={uploading} onClick={() => inputRef.current?.click()}>
      <Upload className="size-4" aria-hidden="true" />
      {uploading ? "Uploading…" : "Attach a file"}
    </Button>
  );

  return (
    // The whole section takes a drop: a file dragged from the desktop lands on
    // the record without finding the button first.
    <div
      className={cn("rec-fz", dragging && "is-drag")}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (event.dataTransfer.files.length) void uploadAll(event.dataTransfer.files);
      }}
    >
      <TabHeading title="Files" count={files.length} actions={attach} />
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          if (event.target.files?.length) void uploadAll(event.target.files);
        }}
      />

      {query.error ? (
        <Alert tone="danger" title="Couldn't load the files">
          {getApiErrorMessage(query.error)}
        </Alert>
      ) : null}

      {query.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : files.length === 0 ? (
        <TabEmpty icon={<Upload />} title="No files attached" action={attach} />
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="rec-tt" aria-label="Files">
            <thead>
              <tr>
                <th>Name</th>
                <th className="is-wide">Added by</th>
                <th className="is-wide">Added</th>
                <th className="is-num">Size</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {files.map((file) => {
                const image = /\.(png|jpe?g|gif|webp|svg|heic)$/i.test(file.name);
                const Icon = image ? ImageIcon : FileText;
                return (
                  <tr key={file.id} className="rec-row-in">
                    <td>
                      <span className="rec-cellid">
                        <Icon aria-hidden="true" />
                        <span className="rec-cellid-t">
                          <a href={file.url} target="_blank" rel="noreferrer">
                            {file.name}
                          </a>
                          {file.note ? <span className="sub">{file.note}</span> : null}
                        </span>
                      </span>
                    </td>
                    <td className="is-wide">
                      <span className="inline-flex items-center gap-2">
                        <Face name={file.uploadedBy?.name} size={20} />
                        {file.uploadedBy?.name?.split(/\s+/)[0] ?? "Someone"}
                      </span>
                    </td>
                    <td className="is-mono is-wide">
                      <ClientDate value={file.createdAt} />
                    </td>
                    <td className="is-num is-mono">{formatFileSize(file.size) ?? "—"}</td>
                    <td className="rec-tt-acts">
                      <span>
                        <a
                          href={file.url}
                          target="_blank"
                          rel="noreferrer"
                          className="rec-ic-btn"
                          aria-label={`Download ${file.name}`}
                          title="Download"
                        >
                          <Download aria-hidden="true" />
                        </a>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button type="button" className="rec-ic-btn" aria-label={`More for ${file.name}`}>
                              <DotsThree aria-hidden="true" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              variant="destructive"
                              disabled={remove.isPending}
                              onClick={() => remove.mutate(file.id)}
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                              Delete file
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
