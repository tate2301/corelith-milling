/**
 * Migration witness for the payroll funding link. Execute the shipped SQL on
 * an isolated pre-funding schema, never on the shared application database.
 * The detail API includes fundingRequisitions even when there are none, so
 * the missing foreign-key column breaks reads of existing payroll runs too.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const sql = readFileSync(path.resolve(__dirname,
  "../../prisma/migrations/20261223090000_payroll_funding_requisitions/migration.sql"), "utf8");

// Only the pre-existing columns needed to exercise this additive migration.
const fundingQuery = `SELECT r.id FROM "CrmRequisition" r
  WHERE r."companyId" = 'workspace' AND r."payrollRunId" = 'run'`;

beforeAll(async () => {
  await db.exec(`
    CREATE TYPE "CrmRequisitionCategory" AS ENUM (
      'FUEL', 'AIRTIME', 'TRANSPORT', 'MATERIALS', 'EQUIPMENT', 'LABOUR',
      'SUBSISTENCE', 'ACCOMMODATION', 'OTHER', 'STOCK'
    );
    CREATE TABLE "PayrollRun" (id TEXT PRIMARY KEY);
    CREATE TABLE "CrmRequisition" (
      id TEXT PRIMARY KEY, "companyId" TEXT NOT NULL,
      category "CrmRequisitionCategory" NOT NULL, amount NUMERIC(14,2) NOT NULL
    );
    INSERT INTO "PayrollRun" VALUES ('run');
    INSERT INTO "CrmRequisition" VALUES ('existing', 'workspace', 'OTHER', 12.34);
  `);
}, 30000);

afterAll(async () => { await db.close(); });

describe("payroll funding migration", () => {
  it("repairs the missing-column read without altering existing requisitions", async () => {
    await expect(db.query(fundingQuery)).rejects.toMatchObject({ code: "42703" });
    await db.exec(sql);
    expect((await db.query(fundingQuery)).rows).toEqual([]);
    expect((await db.query(`SELECT id, amount::text, "payrollRunId" FROM "CrmRequisition"`)).rows)
      .toEqual([{ id: "existing", amount: "12.34", payrollRunId: null }]);
  });

  it("stores PAYROLL requests and reads only the requested workspace and run", async () => {
    await db.exec(`
      INSERT INTO "PayrollRun" VALUES ('other-run');
      INSERT INTO "CrmRequisition" (id, "companyId", category, amount, "payrollRunId") VALUES
        ('funding', 'workspace', 'PAYROLL', 100, 'run'),
        ('other-workspace', 'elsewhere', 'PAYROLL', 200, 'run'),
        ('other-run', 'workspace', 'PAYROLL', 300, 'other-run');
    `);
    expect((await db.query(fundingQuery)).rows).toEqual([{ id: "funding" }]);
    await expect(db.exec(`INSERT INTO "CrmRequisition"
      (id, "companyId", category, amount, "payrollRunId")
      VALUES ('invalid', 'workspace', 'PAYROLL', 1, 'missing-run')`))
      .rejects.toMatchObject({ code: "23503" });
  });

  it("indexes funding lookups by workspace and run", async () => {
    const result = await db.query<{ indexdef: string }>(`SELECT indexdef FROM pg_indexes
      WHERE indexname = 'CrmRequisition_companyId_payrollRunId_idx'`);
    expect(result.rows[0]?.indexdef).toContain('("companyId", "payrollRunId")');
  });

  it("cascades run ID updates and preserves requisitions when the run is deleted", async () => {
    await db.exec(`UPDATE "PayrollRun" SET id = 'renamed-run' WHERE id = 'run'`);
    expect((await db.query(`SELECT "payrollRunId" FROM "CrmRequisition" WHERE id = 'funding'`)).rows)
      .toEqual([{ payrollRunId: "renamed-run" }]);
    await db.exec(`DELETE FROM "PayrollRun" WHERE id = 'renamed-run'`);
    expect((await db.query(`SELECT category, amount::text, "payrollRunId"
      FROM "CrmRequisition" WHERE id = 'funding'`)).rows)
      .toEqual([{ category: "PAYROLL", amount: "100.00", payrollRunId: null }]);
  });
});
