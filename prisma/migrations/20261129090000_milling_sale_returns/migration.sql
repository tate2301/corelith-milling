-- Grandmeal's returns after a sale: a credit note for the bags given back,
-- which come back on hold for QC or are written off.

CREATE TABLE "MillingSaleReturn" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "creditNoteId" TEXT,
  "reason" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MillingSaleReturn_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MillingSaleReturn_source_check" CHECK ("sourceType" IN ('DELIVERY', 'SALE'))
);
CREATE UNIQUE INDEX "MillingSaleReturn_companyId_code_key" ON "MillingSaleReturn"("companyId", "code");
CREATE INDEX "MillingSaleReturn_companyId_sourceType_sourceId_idx" ON "MillingSaleReturn"("companyId", "sourceType", "sourceId");

CREATE TABLE "MillingSaleReturnLine" (
  "id" TEXT NOT NULL,
  "returnId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "bags" INTEGER NOT NULL,
  "unitPrice" DECIMAL(12,4) NOT NULL,
  "disposition" TEXT NOT NULL,
  "lotId" TEXT,
  CONSTRAINT "MillingSaleReturnLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MillingSaleReturnLine_bags_check" CHECK ("bags" > 0),
  CONSTRAINT "MillingSaleReturnLine_price_check" CHECK ("unitPrice" >= 0),
  CONSTRAINT "MillingSaleReturnLine_disposition_check" CHECK ("disposition" IN ('BACK', 'WRITE_OFF')),
  CONSTRAINT "MillingSaleReturnLine_lot_check" CHECK (("disposition" = 'BACK') = ("lotId" IS NOT NULL))
);
CREATE INDEX "MillingSaleReturnLine_returnId_idx" ON "MillingSaleReturnLine"("returnId");
ALTER TABLE "MillingSaleReturnLine" ADD CONSTRAINT "MillingSaleReturnLine_returnId_fkey"
  FOREIGN KEY ("returnId") REFERENCES "MillingSaleReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
