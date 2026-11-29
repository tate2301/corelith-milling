-- Grandmeal's trips (docs/milling/grandmeal-workflow.md, Stages 3 to 6):
-- a trip carries a sales rep and a dispatch date, its deliveries (one
-- order's allocation each) and spare bags, the batches loaded, the driver's
-- readings out and in, security's approvals at the gate, and the count back.

ALTER TABLE "MillingDelivery"
  ADD COLUMN "salesRepId" TEXT,
  ADD COLUMN "dispatchDate" DATE,
  ADD COLUMN "truckLocationId" TEXT,
  ADD COLUMN "storeLocationId" TEXT,
  ADD COLUMN "loadedById" TEXT,
  ADD COLUMN "loadedAt" TIMESTAMP(3),
  ADD COLUMN "fuelOutLitres" DECIMAL(8,2),
  ADD COLUMN "driverOutAt" TIMESTAMP(3),
  ADD COLUMN "fuelInLitres" DECIMAL(8,2),
  ADD COLUMN "driverInAt" TIMESTAMP(3),
  ADD COLUMN "gateOutById" TEXT,
  ADD COLUMN "gateInById" TEXT,
  ADD COLUMN "countedById" TEXT,
  ADD COLUMN "balancedAt" TIMESTAMP(3);

-- Proof of delivery moves to each delivery. An older trip keeps who received it in its notes.
UPDATE "MillingDelivery"
SET "notes" = concat_ws(E'\n', "notes", 'Received by ' || "receivedBy")
WHERE "receivedBy" IS NOT NULL;
ALTER TABLE "MillingDelivery" RENAME COLUMN "deliveredAt" TO "returnedAt";
ALTER TABLE "MillingDelivery"
  DROP COLUMN "receivedBy",
  DROP COLUMN "signatureUrl",
  DROP COLUMN "photoUrl",
  DROP COLUMN "latitude",
  DROP COLUMN "longitude";

-- The old statuses, as the spec names them.
UPDATE "MillingDelivery" SET "status" = 'PLANNED' WHERE "status" = 'LOADING';
UPDATE "MillingDelivery" SET "status" = 'OUT' WHERE "status" = 'DISPATCHED';
UPDATE "MillingDelivery" SET "status" = 'RETURNED' WHERE "status" = 'DELIVERED';
ALTER TABLE "MillingDelivery" ADD CONSTRAINT "MillingDelivery_status_check"
  CHECK ("status" IN ('PLANNED', 'LOADED', 'OUT', 'RETURNED', 'BALANCED', 'CLOSED', 'CANCELLED'));
CREATE INDEX "MillingDelivery_salesRepId_status_idx" ON "MillingDelivery"("salesRepId", "status");

-- A loaded batch need not be for one order: the trip's deliveries and spares share the load.
ALTER TABLE "MillingDeliveryLine"
  ALTER COLUMN "orderId" DROP NOT NULL,
  ALTER COLUMN "orderLineId" DROP NOT NULL,
  ADD COLUMN "missingBags" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MillingDeliveryLine" ADD CONSTRAINT "MillingDeliveryLine_count_check"
  CHECK ("bags" > 0 AND "returnedBags" >= 0 AND "damagedBags" >= 0 AND "missingBags" >= 0);

CREATE TABLE "MillingTripDelivery" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "stop" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "shortAction" TEXT,
    "payment" TEXT,
    "paidAmount" DECIMAL(12,2),
    "grossAmount" DECIMAL(12,2),
    "discount" DECIMAL(12,2),
    "amountDue" DECIMAL(12,2),
    "invoiceId" TEXT,
    "receivedBy" TEXT,
    "photoUrl" TEXT,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "assignedById" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "MillingTripDelivery_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MillingTripDelivery_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "MillingDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MillingTripDelivery_status_check" CHECK ("status" IN ('ASSIGNED', 'COMPLETE', 'CLOSED', 'CANCELLED')),
    CONSTRAINT "MillingTripDelivery_short_check" CHECK ("shortAction" IS NULL OR "shortAction" IN ('CLOSE_SHORT', 'DELIVER_LATER'))
);
CREATE INDEX "MillingTripDelivery_tripId_idx" ON "MillingTripDelivery"("tripId");
CREATE INDEX "MillingTripDelivery_companyId_status_idx" ON "MillingTripDelivery"("companyId", "status");
CREATE INDEX "MillingTripDelivery_orderId_idx" ON "MillingTripDelivery"("orderId");

CREATE TABLE "MillingTripDeliveryLine" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "orderLineId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "bags" INTEGER NOT NULL,
    "deliveredBags" INTEGER,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,

    CONSTRAINT "MillingTripDeliveryLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MillingTripDeliveryLine_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "MillingTripDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MillingTripDeliveryLine_bags_check" CHECK ("bags" > 0 AND ("deliveredBags" IS NULL OR ("deliveredBags" >= 0 AND "deliveredBags" <= "bags")) AND "discount" >= 0)
);
CREATE INDEX "MillingTripDeliveryLine_deliveryId_idx" ON "MillingTripDeliveryLine"("deliveryId");

CREATE TABLE "MillingTripSpare" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "bags" INTEGER NOT NULL,

    CONSTRAINT "MillingTripSpare_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MillingTripSpare_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "MillingDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MillingTripSpare_bags_check" CHECK ("bags" > 0)
);
CREATE UNIQUE INDEX "MillingTripSpare_tripId_productId_key" ON "MillingTripSpare"("tripId", "productId");
