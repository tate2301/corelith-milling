"use client";

import * as React from "react";
import { Button, Drawer } from "@/components/core";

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
  const iframeRef = React.useRef<HTMLIFrameElement>(null);

  const pdfUrl = lineItemId ? `/api/payroll/payslips/${lineItemId}/pdf` : null;
  const downloadUrl = lineItemId ? `/api/payroll/payslips/${lineItemId}/pdf?download=1` : null;

  const handlePrint = () => {
    if (iframeRef.current && iframeRef.current.contentWindow) {
      try {
        iframeRef.current.contentWindow.focus();
        iframeRef.current.contentWindow.print();
      } catch (err) {
        console.error("Failed to trigger print directly, opening in window:", err);
        if (pdfUrl) {
          window.open(pdfUrl, "_blank");
        }
      }
    }
  };

  const handleDownload = () => {
    if (downloadUrl) {
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = `payslip-${employeeName || "employee"}-${periodKey || "period"}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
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
          <Button
            variant="default"
            icon="print"
            onClick={handlePrint}
            disabled={!pdfUrl}
          >
            Print
          </Button>
          <Button
            variant="primary"
            icon="export"
            onClick={handleDownload}
            disabled={!downloadUrl}
          >
            Download PDF
          </Button>
        </>
      }
    >
      <div className="h-[75vh] w-full overflow-hidden rounded-md border border-[var(--color-border-subtle)] bg-[var(--color-surface-sunken)]">
        {pdfUrl ? (
          <iframe
            ref={iframeRef}
            src={pdfUrl}
            title={`Payslip for ${employeeName || "Employee"}`}
            className="h-full w-full border-0 bg-white"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-[var(--color-text-subtle)]">
            No payslip selected for preview.
          </div>
        )}
      </div>
    </Drawer>
  );
}
