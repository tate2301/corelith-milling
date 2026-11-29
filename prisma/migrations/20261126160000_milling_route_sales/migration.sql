-- Grandmeal's route sales and new customers on the road (Stage 4): a sale
-- from a truck's spare bags on its trip, any payment method, made once even
-- when queued offline; and who added a customer, on which trip.

ALTER TABLE "MillingSale" ADD COLUMN "routeTripId" TEXT, ADD COLUMN "clientRequestId" TEXT;
ALTER TABLE "MillingSale" DROP CONSTRAINT "MillingSale_source_check";
ALTER TABLE "MillingSale" ADD CONSTRAINT "MillingSale_source_check" CHECK ("source" IN ('OFFICE', 'TRIP', 'ROUTE'));
ALTER TABLE "MillingSale" DROP CONSTRAINT "MillingSale_payment_check";
ALTER TABLE "MillingSale" ADD CONSTRAINT "MillingSale_payment_check" CHECK ("payment" IN ('CASH', 'ECOCASH', 'BANK', 'ON_ACCOUNT'));
ALTER TABLE "MillingSale" ADD CONSTRAINT "MillingSale_routeTripId_fkey" FOREIGN KEY ("routeTripId") REFERENCES "MillingDelivery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "MillingSale_routeTripId_idx" ON "MillingSale"("routeTripId");
CREATE UNIQUE INDEX "MillingSale_companyId_clientRequestId_key" ON "MillingSale"("companyId", "clientRequestId");

ALTER TABLE "MillingTripDelivery" ADD COLUMN "clientRequestId" TEXT;

CREATE TABLE "MillingCustomerOrigin" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "addedById" TEXT NOT NULL,
    "tripId" TEXT,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MillingCustomerOrigin_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MillingCustomerOrigin_customerId_key" ON "MillingCustomerOrigin"("customerId");
CREATE INDEX "MillingCustomerOrigin_companyId_tripId_idx" ON "MillingCustomerOrigin"("companyId", "tripId");
