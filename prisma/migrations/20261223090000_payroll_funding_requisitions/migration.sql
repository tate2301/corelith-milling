-- The payroll funding relation shipped in the Prisma schema without its DDL.
-- Even an unfunded run reads this column through fundingRequisitions.
ALTER TYPE "CrmRequisitionCategory" ADD VALUE 'PAYROLL';

ALTER TABLE "CrmRequisition" ADD COLUMN "payrollRunId" TEXT;

CREATE INDEX "CrmRequisition_companyId_payrollRunId_idx"
ON "CrmRequisition"("companyId", "payrollRunId");

ALTER TABLE "CrmRequisition" ADD CONSTRAINT "CrmRequisition_payrollRunId_fkey"
FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
