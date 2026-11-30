-- Grandmeal's count back and close-out (Stages 5 and 6): why damaged bags
-- were written off, and how accounting settled missing bags.

ALTER TABLE "MillingDeliveryLine"
  ADD COLUMN "damageReason" TEXT,
  ADD COLUMN "missingSettlement" TEXT,
  ADD COLUMN "missingSettledById" TEXT,
  ADD COLUMN "missingSettledAt" TIMESTAMP(3);
ALTER TABLE "MillingDeliveryLine" ADD CONSTRAINT "MillingDeliveryLine_settlement_check"
  CHECK ("missingSettlement" IS NULL OR "missingSettlement" IN ('CHARGE_DRIVER', 'CHARGE_REP', 'WRITE_OFF'));
