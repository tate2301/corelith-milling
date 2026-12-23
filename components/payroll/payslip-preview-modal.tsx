"use client";

import * as React from "react";
import { Button, Drawer } from "@/components/core";
import { useToast } from "@/components/ui/use-toast";

export interface PayslipPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lineItemId: string | null;
  employeeName?: string;
  periodKey?: string;
}

export function PayslipPreviewModal({
  open,
  onOpenChange,
  lineItemId,
  employeeName,
  periodKey,
}: PayslipPreviewModalProps) {
  const { toast } = useToast();
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const [downloading, setDownloading] = React.useState(false);

  const pdfUrl = lineItemId ? `/api/payroll/payslips/${lineItemId}/pdf` : null;
  const downloadUrl = lineItemId ? `/api/payroll/payslips/${lineItemId}/pdf?download=1` : null;

  const handlePrint = () => {
    if (iframeRef.current && iframeRef.current.contentWindow) {
      try {
        iframeRef.current.contentWindow.focus();
        iframeRef.current.contentWindow.print();
        return;
      } catch {
        // Fallback below
      }
    }
    if (pdfUrl) {
      window.open(pdfUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleDownload = async () => {
    if (!downloadUrl) return;
    setDownloading(true);
    try {
      const response = await fetch(downloadUrl, { credentials: "include" });
      if (!response.ok) {
        let message = "Could not download payslip PDF.";
        try {
          const data = (await response.json()) as { error?: string; message?: string };
          message = data.error || data.message || message;
        } catch {
          // ignore non-JSON body
        }
        toast({ title: "Payslip download failed", description: message, variant: "destructive" });
        return;
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const safeName = (employeeName || "employee").replace(/[^a-zA-Z0-9_-]+/g, "-");
      const safePeriod = (periodKey || "period").replace(/[^a-zA-Z0-9_-]+/g, "-");
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = `payslip-${safeName}-${safePeriod}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    } catch {
      toast({
        title: "Payslip download failed",
        description: "Check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={employeeName ? `Payslip: ${employeeName}` : "Payslip preview"}
      sub={periodKey ? `Period ${periodKey} · Official payroll document` : "Official payroll document"}
      width={780}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Close</Button>
          <Button variant="default" icon="print" onClick={handlePrint} disabled={!pdfUrl}>
            Print
          </Button>
          <Button
            variant="primary"
            icon="export"
            busy={downloading}
            onClick={() => void handleDownload()}
            disabled={!downloadUrl || downloading}
          >
            Download PDF
          </Button>
        </>
      }
    >
      <div
        style={{
          height: "75vh",
          width: "100%",
          overflow: "hidden",
          borderRadius: 8,
          border: "1px solid var(--border)",
          background: "var(--surface-muted)",
        }}
      >
        {pdfUrl ? (
          <iframe
            ref={iframeRef}
            src={pdfUrl}
            title={`Payslip for ${employeeName || "Employee"}`}
            style={{ height: "100%", width: "100%", border: 0, background: "#ffffff" }}
          />
        ) : (
          <div
            className="muted"
            style={{
              display: "flex",
              height: "100%",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            No payslip selected for preview.
          </div>
        )}
      </div>
    </Drawer>
  );
}
