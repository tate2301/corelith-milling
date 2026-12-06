-- A logged order carries the quotation made for its buyer, so its PDF can be
-- downloaded and sent, and the invoice that follows delivery agrees with it.

ALTER TABLE "MillingCustomerOrder" ADD COLUMN "quotationId" TEXT;
CREATE UNIQUE INDEX "MillingCustomerOrder_quotationId_key" ON "MillingCustomerOrder"("quotationId");
