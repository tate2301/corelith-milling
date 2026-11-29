-- The sales desk: an order is assigned to a rep and, if wanted, a driver;
-- bags a buyer did not take can be sold to another customer on the same trip.

ALTER TABLE "MillingCustomerOrder" ADD COLUMN "driverId" TEXT;
CREATE INDEX "MillingCustomerOrder_driverId_status_idx" ON "MillingCustomerOrder"("driverId", "status");

ALTER TABLE "MillingTripDelivery" DROP CONSTRAINT "MillingTripDelivery_short_check";
ALTER TABLE "MillingTripDelivery" ADD CONSTRAINT "MillingTripDelivery_short_check"
  CHECK ("shortAction" IS NULL OR "shortAction" IN ('CLOSE_SHORT', 'SELL_ELSEWHERE', 'DELIVER_LATER'));
