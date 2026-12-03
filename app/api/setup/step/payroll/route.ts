import { NextRequest, NextResponse } from "next/server";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { isOrgAdminRole } from "@/lib/preferences/nav";
import {
  correctPayeBand,
  createAndApproveRun,
  openPeriod,
  payOutCash,
  SetupStepRefusal,
  writeCycleAndTax,
  writeEmployee,
  writePayProfile,
  SETUP_EMPLOYEE_POSITIONS,
} from "@/lib/setup/payroll-steps";

/**
 * The payroll track's setup writes (SU-Payroll-1/2/3): one route, dispatched on
 * `step`, gated exactly like `/api/setup/step` (validateSession +
 * `isOrgAdminRole`). The screens in
 * `components/setup/step-screens/payroll.tsx` are its only callers.
 *
 * The acting user is the session user: the approvals (`pay`, `first-run`) and
 * the cash custodian (`pay-out`, when the screen does not name one) default to
 * them — and `pay-out` answers **409 with the board's own sentence** when the
 * custodian is the run's approver, because one person cannot pay alone
 * (SU-Gaps #6).
 */

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** "Transport 20.00" — the extras rows the Pay screen edits. */
function readExtras(value: unknown): Array<{ label: string; amount: number }> | undefined {
  if (!Array.isArray(value)) return undefined;
  const extras: Array<{ label: string; amount: number }> = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const label = (item as Record<string, unknown>).label;
    const amount = (item as Record<string, unknown>).amount;
    if (typeof label === "string" && typeof amount === "number") {
      extras.push({ label, amount });
    }
  }
  return extras;
}

export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { session } = sessionResult;
    if (!isOrgAdminRole(session.user.role)) {
      return errorResponse("Insufficient permissions to change setup", 403);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const step = str(body?.step);
    const companyId = session.user.companyId;

    /* 1 · Employees (SU-Payroll-1) */
    if (step === "employees") {
      const position = str(body?.position);
      const employee = await writeEmployee(companyId, {
        name: str(body?.name),
        phone: str(body?.phone),
        ...(position ? { position: str(body?.position) as (typeof SETUP_EMPLOYEE_POSITIONS)[number] } : {}),
        nextOfKinName: str(body?.nextOfKinName),
        nextOfKinPhone: str(body?.nextOfKinPhone),
        villageOfOrigin: str(body?.villageOfOrigin),
        photoUrl: str(body?.photoUrl),
        ...(str(body?.dateOfBirth) ? { dateOfBirth: str(body?.dateOfBirth) } : {}),
      });
      return successResponse({ step, employee });
    }

    /* 2 · Pay (SU-Payroll-1) — a manager or owner approves */
    if (step === "pay") {
      const templateBody = body?.template as Record<string, unknown> | undefined;
      const assignmentBody = body?.assignment as Record<string, unknown> | undefined;
      const position = str(templateBody?.position);
      const baseAmount = typeof templateBody?.baseAmount === "number" ? templateBody.baseAmount : 0;

      const result = await writePayProfile(companyId, session.user.id, {
        template: {
          name: str(templateBody?.name),
          ...(position ? { position: position as (typeof SETUP_EMPLOYEE_POSITIONS)[number] } : {}),
          baseAmount,
          ...(str(templateBody?.currency) ? { currency: str(templateBody?.currency) } : {}),
        },
        ...(str(assignmentBody?.employeeId)
          ? {
              assignment: {
                employeeId: str(assignmentBody?.employeeId),
                ...(typeof assignmentBody?.baseAmount === "number"
                  ? { baseAmount: assignmentBody.baseAmount }
                  : {}),
                extras: readExtras(assignmentBody?.extras),
              },
            }
          : {}),
      });
      return successResponse({ step, ...result });
    }

    /* 3 · Cycle and tax (SU-Payroll-2) */
    if (step === "cycle") {
      const cycle = str(body?.cycle);
      const numbersBody = Array.isArray(body?.numbers) ? (body?.numbers as unknown[]) : [];
      const numbers = numbersBody
        .map((entry) => entry as Record<string, unknown>)
        .filter((entry) => typeof entry.employeeId === "string")
        .map((entry) => ({
          employeeId: entry.employeeId as string,
          ...(typeof entry.taxNumber === "string" ? { taxNumber: entry.taxNumber } : {}),
          ...(typeof entry.nssaNumber === "string" ? { nssaNumber: entry.nssaNumber } : {}),
        }));

      const result = await writeCycleAndTax(companyId, {
        cycle: cycle as "MONTHLY" | "FORTNIGHTLY",
        paidIn: str(body?.paidIn),
        numbers,
      });
      return successResponse({ step, ...result });
    }

    /* SU-Gaps #4 — a manager corrects a statutory rate */
    if (step === "correct-band") {
      if (typeof body?.bandId !== "string") {
        return errorResponse("Which band?", 400);
      }
      const rate = typeof body?.rate === "number" ? body.rate : undefined;
      const lowerBound = typeof body?.lowerBound === "number" ? body.lowerBound : undefined;
      const upperBound =
        body?.upperBound === null
          ? null
          : typeof body?.upperBound === "number"
            ? body.upperBound
            : undefined;

      const band = await correctPayeBand(companyId, {
        bandId: body.bandId,
        ...(rate !== undefined ? { rate } : {}),
        ...(lowerBound !== undefined ? { lowerBound } : {}),
        ...(upperBound !== undefined ? { upperBound } : {}),
      });
      return successResponse({ step, band });
    }

    /* SU-Gaps #11 — open the period the run falls in */
    if (step === "open-period") {
      const now = new Date();
      const year = typeof body?.year === "number" ? body.year : now.getUTCFullYear();
      const month = typeof body?.month === "number" ? body.month : now.getUTCMonth() + 1;
      const period = await openPeriod(companyId, { year, month });
      return successResponse({ step, period });
    }

    /* 4 · First pay run (SU-Payroll-2) — a manager or owner approves */
    if (step === "first-run") {
      const periodId = typeof body?.periodId === "string" ? body.periodId : undefined;
      const run = await createAndApproveRun(companyId, {
        actingUserId: session.user.id,
        ...(periodId ? { periodId } : {}),
      });
      return successResponse({ step, run });
    }

    /* 5 · Pay and payslips (SU-Payroll-3) — cash, under a second person */
    if (step === "pay-out") {
      const runId = typeof body?.runId === "string" ? body.runId : undefined;
      const cashCustodianId =
        typeof body?.cashCustodianId === "string" ? body.cashCustodianId : session.user.id;
      const result = await payOutCash(companyId, {
        ...(runId ? { runId } : {}),
        cashCustodianId,
        actingUserId: session.user.id,
      });
      if (result.refused) {
        // The board's own words (SU-Resume): "Needs a second person / Invite a
        // manager".
        return errorResponse("Needs a second person. Invite a manager.", 409, {
          reason: result.reason,
        });
      }
      return successResponse({ step, batch: result });
    }

    return errorResponse("Not a step this setup writes", 400);
  } catch (error) {
    if (error instanceof SetupStepRefusal) {
      return errorResponse(error.message, error.status);
    }
    return errorResponse("The step did not save", 500);
  }
}