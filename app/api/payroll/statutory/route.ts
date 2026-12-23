import { NextRequest, NextResponse } from "next/server"
import { PayrollCycle, StatutoryRateKey, TaxCreditKey } from "@prisma/client"
import { z } from "zod"

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils"
import { ensureHrPayrollDefaults } from "@/lib/hr/bootstrap"
import { hrPermissionDenial } from "@/lib/hr/permissions"
import { prisma } from "@/lib/prisma"

/**
 * Statutory tables in force for a given month, plus write operations for
 * configuring PAYE bands, statutory levies, tax credits, and NEC agreements.
 *
 * Effective-dating means the same predicate as `lib/hr/statutory/tables.ts`:
 * started on or before the month end, and not ended by the month start.
 */

const querySchema = z.object({
  asOf: z.string().regex(/^\d{4}-\d{2}$/, { message: "asOf must look like 2026-08" }),
})

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "Date must be YYYY-MM-DD" })
  .transform((value) => new Date(`${value}T00:00:00.000Z`))

const optionalIsoDate = z
  .union([isoDate, z.literal(""), z.null(), z.undefined()])
  .transform((value) => (value instanceof Date ? value : null))

const payeBandSchema = z.object({
  lowerBound: z.coerce.number().min(0),
  upperBound: z.union([z.coerce.number().min(0), z.literal(""), z.null()]).transform((v) =>
    v === "" || v === null ? null : v,
  ),
  ratePercent: z.coerce.number().min(0).max(100),
  deductAmount: z.coerce.number().min(0).default(0),
})

const upsertSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("paye"),
    id: z.string().uuid().optional(),
    currency: z.string().trim().min(2).max(8),
    cycle: z.nativeEnum(PayrollCycle).default(PayrollCycle.MONTHLY),
    label: z.string().trim().min(1).max(120),
    effectiveFrom: isoDate,
    effectiveTo: optionalIsoDate,
    source: z.string().trim().max(240).optional().nullable(),
    bands: z.array(payeBandSchema).min(1, "At least one tax band is required"),
  }),
  z.object({
    kind: z.literal("rate"),
    id: z.string().uuid().optional(),
    key: z.nativeEnum(StatutoryRateKey),
    currency: z
      .string()
      .trim()
      .max(8)
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v.toUpperCase() : null)),
    ratePercent: z.coerce.number().min(0).max(100),
    ceilingAmount: z
      .union([z.coerce.number().min(0), z.literal(""), z.null(), z.undefined()])
      .transform((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
    floorAmount: z
      .union([z.coerce.number().min(0), z.literal(""), z.null(), z.undefined()])
      .transform((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
    effectiveFrom: isoDate,
    effectiveTo: optionalIsoDate,
    source: z.string().trim().max(240).optional().nullable(),
  }),
  z.object({
    kind: z.literal("credit"),
    id: z.string().uuid().optional(),
    key: z.nativeEnum(TaxCreditKey),
    currency: z.string().trim().min(2).max(8),
    amount: z
      .union([z.coerce.number().min(0), z.literal(""), z.null(), z.undefined()])
      .transform((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
    ratePercent: z
      .union([z.coerce.number().min(0).max(100), z.literal(""), z.null(), z.undefined()])
      .transform((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
    effectiveFrom: isoDate,
    effectiveTo: optionalIsoDate,
    source: z.string().trim().max(240).optional().nullable(),
  }),
  z.object({
    kind: z.literal("nec"),
    id: z.string().uuid().optional(),
    councilName: z.string().trim().min(1).max(160),
    currency: z.string().trim().min(2).max(8).default("USD"),
    employeeRatePercent: z
      .union([z.coerce.number().min(0).max(100), z.literal(""), z.null(), z.undefined()])
      .transform((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
    employeeFixedAmount: z
      .union([z.coerce.number().min(0), z.literal(""), z.null(), z.undefined()])
      .transform((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
    employerRatePercent: z
      .union([z.coerce.number().min(0).max(100), z.literal(""), z.null(), z.undefined()])
      .transform((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
    employerFixedAmount: z
      .union([z.coerce.number().min(0), z.literal(""), z.null(), z.undefined()])
      .transform((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)),
    effectiveFrom: isoDate,
    effectiveTo: optionalIsoDate,
    source: z.string().trim().max(240).optional().nullable(),
    isActive: z.boolean().optional().default(true),
  }),
])

export async function GET(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request)
    if (sessionResult instanceof NextResponse) return sessionResult
    const { session } = sessionResult
    const denial = hrPermissionDenial(session, "hr.statutory", "view")
    if (denial) return errorResponse(denial, 403)

    const parsed = querySchema.safeParse({
      asOf: request.nextUrl.searchParams.get("asOf") ?? "",
    })
    if (!parsed.success) {
      return errorResponse("Validation failed", 400, parsed.error.issues)
    }

    const companyId = session.user.companyId
    await ensureHrPayrollDefaults(companyId)

    const [year, month] = parsed.data.asOf.split("-").map(Number)
    const monthStart = new Date(Date.UTC(year, month - 1, 1))
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999))

    const covers = {
      effectiveFrom: { lte: monthEnd },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: monthStart } }],
    }

    const [payeTables, rates, credits, necAgreements] = await Promise.all([
      prisma.payeTable.findMany({
        where: { companyId, ...covers },
        orderBy: [{ currency: "asc" }, { effectiveFrom: "desc" }],
        include: {
          bands: {
            orderBy: [{ sortOrder: "asc" }, { lowerBound: "asc" }],
            select: {
              id: true,
              lowerBound: true,
              upperBound: true,
              ratePercent: true,
              deductAmount: true,
            },
          },
        },
      }),
      prisma.statutoryRate.findMany({
        where: { companyId, ...covers },
        orderBy: [{ key: "asc" }, { currency: "asc" }, { effectiveFrom: "desc" }],
      }),
      prisma.taxCredit.findMany({
        where: { companyId, ...covers },
        orderBy: [{ key: "asc" }, { currency: "asc" }, { effectiveFrom: "desc" }],
      }),
      prisma.necAgreement.findMany({
        where: { companyId, isActive: true, ...covers },
        orderBy: [{ effectiveFrom: "desc" }],
      }),
    ])

    const newestByKey = <T extends { effectiveFrom: Date }>(
      rows: T[],
      key: (row: T) => string,
    ) => {
      const seen = new Map<string, T>()
      for (const row of rows) if (!seen.has(key(row))) seen.set(key(row), row)
      return Array.from(seen.values())
    }

    const currentTables = newestByKey(payeTables, (row) => `${row.currency}:${row.cycle}`)
    const currentRates = newestByKey(rates, (row) => `${row.key}:${row.currency ?? ""}`)
    const currentCredits = newestByKey(credits, (row) => `${row.key}:${row.currency}`)

    return successResponse({
      asOf: parsed.data.asOf,
      payeTables: currentTables,
      rates: currentRates,
      credits: currentCredits,
      necAgreements,
      seededCount:
        currentTables.filter((row) => row.isSeeded).length +
        currentRates.filter((row) => row.isSeeded).length +
        currentCredits.filter((row) => row.isSeeded).length,
      can: {
        configure: !hrPermissionDenial(session, "hr.statutory", "configure"),
      },
    })
  } catch (error) {
    console.error("[API] GET /api/payroll/statutory error:", error)
    return errorResponse("Failed to load statutory tables")
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request)
    if (sessionResult instanceof NextResponse) return sessionResult
    const { session } = sessionResult
    const denial = hrPermissionDenial(session, "hr.statutory", "configure")
    if (denial) return errorResponse(denial, 403)

    const body = await request.json()
    const parsed = upsertSchema.safeParse(body)
    if (!parsed.success) {
      return errorResponse("Validation failed", 400, parsed.error.issues)
    }

    const companyId = session.user.companyId
    const input = parsed.data

    if (input.kind === "paye") {
      const currency = input.currency.toUpperCase()
      const sortedBands = [...input.bands].sort((a, b) => a.lowerBound - b.lowerBound)

      const table = await prisma.$transaction(async (tx) => {
        const existing = input.id
          ? await tx.payeTable.findFirst({ where: { id: input.id, companyId } })
          : await tx.payeTable.findUnique({
              where: {
                companyId_currency_cycle_effectiveFrom: {
                  companyId,
                  currency,
                  cycle: input.cycle,
                  effectiveFrom: input.effectiveFrom,
                },
              },
            })

        const saved = existing
          ? await tx.payeTable.update({
              where: { id: existing.id },
              data: {
                currency,
                cycle: input.cycle,
                label: input.label,
                effectiveFrom: input.effectiveFrom,
                effectiveTo: input.effectiveTo,
                source: input.source || null,
                isSeeded: false,
              },
            })
          : await tx.payeTable.create({
              data: {
                companyId,
                currency,
                cycle: input.cycle,
                label: input.label,
                effectiveFrom: input.effectiveFrom,
                effectiveTo: input.effectiveTo,
                source: input.source || null,
                isSeeded: false,
              },
            })

        await tx.payeBand.deleteMany({ where: { tableId: saved.id } })
        await tx.payeBand.createMany({
          data: sortedBands.map((band, index) => ({
            tableId: saved.id,
            lowerBound: band.lowerBound,
            upperBound: band.upperBound,
            ratePercent: band.ratePercent,
            deductAmount: band.deductAmount,
            sortOrder: index,
          })),
        })

        return tx.payeTable.findUnique({
          where: { id: saved.id },
          include: { bands: { orderBy: [{ sortOrder: "asc" }, { lowerBound: "asc" }] } },
        })
      })

      return successResponse(table, 200)
    }

    if (input.kind === "rate") {
      const existing = input.id
        ? await prisma.statutoryRate.findFirst({ where: { id: input.id, companyId } })
        : await prisma.statutoryRate.findFirst({
            where: {
              companyId,
              key: input.key,
              currency: input.currency,
              effectiveFrom: input.effectiveFrom,
            },
          })

      const saved = existing
        ? await prisma.statutoryRate.update({
            where: { id: existing.id },
            data: {
              key: input.key,
              currency: input.currency,
              ratePercent: input.ratePercent,
              ceilingAmount: input.ceilingAmount,
              floorAmount: input.floorAmount,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo,
              source: input.source || null,
              isSeeded: false,
            },
          })
        : await prisma.statutoryRate.create({
            data: {
              companyId,
              key: input.key,
              currency: input.currency,
              ratePercent: input.ratePercent,
              ceilingAmount: input.ceilingAmount,
              floorAmount: input.floorAmount,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo,
              source: input.source || null,
              isSeeded: false,
            },
          })

      return successResponse(saved, 200)
    }

    if (input.kind === "credit") {
      const currency = input.currency.toUpperCase()
      const existing = input.id
        ? await prisma.taxCredit.findFirst({ where: { id: input.id, companyId } })
        : await prisma.taxCredit.findUnique({
            where: {
              companyId_key_currency_effectiveFrom: {
                companyId,
                key: input.key,
                currency,
                effectiveFrom: input.effectiveFrom,
              },
            },
          })

      const saved = existing
        ? await prisma.taxCredit.update({
            where: { id: existing.id },
            data: {
              key: input.key,
              currency,
              amount: input.amount,
              ratePercent: input.ratePercent,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo,
              source: input.source || null,
              isSeeded: false,
            },
          })
        : await prisma.taxCredit.create({
            data: {
              companyId,
              key: input.key,
              currency,
              amount: input.amount,
              ratePercent: input.ratePercent,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo,
              source: input.source || null,
              isSeeded: false,
            },
          })

      return successResponse(saved, 200)
    }

    // NEC Agreement
    const currency = input.currency.toUpperCase()
    const existing = input.id
      ? await prisma.necAgreement.findFirst({ where: { id: input.id, companyId } })
      : null

    const saved = existing
      ? await prisma.necAgreement.update({
          where: { id: existing.id },
          data: {
            councilName: input.councilName,
            currency,
            employeeRatePercent: input.employeeRatePercent,
            employeeFixedAmount: input.employeeFixedAmount,
            employerRatePercent: input.employerRatePercent,
            employerFixedAmount: input.employerFixedAmount,
            effectiveFrom: input.effectiveFrom,
            effectiveTo: input.effectiveTo,
            source: input.source || null,
            isActive: input.isActive,
          },
        })
      : await prisma.necAgreement.create({
          data: {
            companyId,
            councilName: input.councilName,
            currency,
            employeeRatePercent: input.employeeRatePercent,
            employeeFixedAmount: input.employeeFixedAmount,
            employerRatePercent: input.employerRatePercent,
            employerFixedAmount: input.employerFixedAmount,
            effectiveFrom: input.effectiveFrom,
            effectiveTo: input.effectiveTo,
            source: input.source || null,
            isActive: input.isActive,
          },
        })

    return successResponse(saved, 200)
  } catch (error) {
    console.error("[API] POST /api/payroll/statutory error:", error)
    return errorResponse("Failed to save statutory configuration")
  }
}
