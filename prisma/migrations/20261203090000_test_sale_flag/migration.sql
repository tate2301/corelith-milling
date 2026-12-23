-- AlterTable
-- SU-Gaps (Test sale) + rule 06: a test sale says it is a test, prints as one
-- and never reaches the books or the fiscal device — no journal, no fiscal
-- number, hidden from reports. A regular sale is `false` and all of those
-- stay exactly as they were.
ALTER TABLE "RetailSale" ADD COLUMN     "isTest" BOOLEAN NOT NULL DEFAULT false;