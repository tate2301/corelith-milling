import bcrypt from "bcryptjs"
import { NextRequest, NextResponse } from "next/server"
import {
  validateSession,
  successResponse,
  errorResponse,
  getPaginationParams,
  paginationResponse,
} from "@/lib/api-utils"
import { hrPermissionDenial } from "@/lib/hr/permissions"
import { toNumberOrZero } from "@/lib/money"
import { prisma } from "@/lib/prisma"
import { repriceCompany } from "@/lib/platform/entitlements"
import { z } from "zod"
import { ensureApproverRole } from "@/lib/workflow/approvals"
import {
  EMPLOYEE_POSITION_VALUES,
  getDefaultEmployeePosition,
  getEmployeePositionOptions,
} from "@/lib/platform/vertical-defaults"
import {
  getAllowedUserRolesForWorkspace,
  resolveWorkspaceProfileForEmployeeModule,
  resolveWorkspaceProfileForRoles,
} from "@/lib/platform/vertical-roles"
import { ROLES, type UserRole } from "@/lib/roles"
import { EmployeeModule, Prisma } from "@prisma/client"

const EMPLOYEE_MODULE_INPUT_VALUES = [
  "HR",
  "GOLD",
  "SCRAP_METAL",
  "CAR_SALES",
  "RETAIL",
  "THRIFT",
  "SCHOOLS",
] as const

type EmployeeModuleInput = (typeof EMPLOYEE_MODULE_INPUT_VALUES)[number]

const employeeSchema = z.object({
  name: z.string().min(1).max(200),
  phone: z.string().min(1).max(30),
  nextOfKinName: z.string().trim().max(200).optional().default(""),
  nextOfKinPhone: z.string().trim().max(30).optional().default(""),
  passportPhotoUrl: z.string().trim().max(2048).optional().default(""),
  nationalIdNumber: z.string().trim().min(1).max(100).optional(),
  nationalIdDocumentUrl: z.string().min(1).max(2048).optional(),
  villageOfOrigin: z.string().trim().max(200).optional().default(""),
  jobTitle: z.string().trim().max(200).optional(),
  position: z.enum(EMPLOYEE_POSITION_VALUES).optional(),
  departmentId: z.string().uuid().optional(),
  gradeId: z.string().uuid().optional(),
  supervisorId: z.string().uuid().optional(),
  employmentType: z
    .enum(["FULL_TIME", "PART_TIME", "CONTRACT", "CASUAL"])
    .optional(),
  hireDate: z
    .string()
    .datetime()
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .optional(),
  terminationDate: z
    .string()
    .datetime()
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .optional(),
  defaultCurrency: z.string().min(1).max(10).optional(),
  isActive: z.boolean().optional(),
  taxNumber: z.string().trim().max(100).optional(),
  nssaNumber: z.string().trim().max(100).optional(),
  taxStatus: z.enum(["STANDARD", "EXEMPT", "CONTRACTOR"]).optional(),
  dateOfBirth: z
    .string()
    .datetime()
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .optional(),
  hasDisability: z.boolean().optional(),
  bankName: z.string().trim().max(100).optional(),
  bankAccountNumber: z.string().trim().max(100).optional(),
  bankBranchCode: z.string().trim().max(100).optional(),
  mobileMoneyProvider: z.string().trim().max(100).optional(),
  mobileMoneyNumber: z.string().trim().max(100).optional(),
  monthlyAmount: z.number().nonnegative().optional(),
  compensationTemplateId: z.string().uuid().optional(),
  moduleAssignments: z
    .array(
      z.object({
        module: z.enum(EMPLOYEE_MODULE_INPUT_VALUES),
        accessRole: z
          .string()
          .trim()
          .min(1)
          .optional(),
        requiresUserAccess: z.boolean().optional(),
        isPrimary: z.boolean().optional(),
        isActive: z.boolean().optional(),
      }),
    )
    .max(10)
    .optional(),
  createUserAccount: z.boolean().optional(),
  userEmail: z.string().email().max(320).optional(),
  userPassword: z.string().min(8).max(200).optional(),
  userRole: z
    .string()
    .trim()
    .min(1)
    .optional(),
  linkUserId: z.string().uuid().optional(),
})

const EMPLOYEE_ID_PREFIX = "EMP-"
const EMPLOYEE_ID_PAD = 4

const ALLOWED_MODULES_BY_WORKSPACE: Record<
  string,
  Array<"HR" | "GOLD" | "SCRAP_METAL" | "CAR_SALES" | "RETAIL" | "SCHOOLS">
> = {
  GOLD_MINE: ["HR", "GOLD"],
  SCRAP_METAL: ["HR", "SCRAP_METAL"],
  AUTOS: ["HR", "CAR_SALES"],
  RETAIL: ["HR", "RETAIL"],
  SCHOOLS: ["HR", "SCHOOLS"],
  GENERAL: ["HR", "SCRAP_METAL", "CAR_SALES", "RETAIL", "SCHOOLS"],
}

function normalizeEmployeeModule(
  module: EmployeeModuleInput,
): "HR" | "GOLD" | "SCRAP_METAL" | "CAR_SALES" | "RETAIL" | "SCHOOLS" {
  return module === "THRIFT" ? "RETAIL" : module
}

function toUserRoleOrNull(value: string | undefined): UserRole | null {
  if (!value) return null
  const normalized = value.trim().toUpperCase()
  if ((ROLES as readonly string[]).includes(normalized)) {
    return normalized as UserRole
  }
  return null
}

async function generateEmployeeId(companyId: string) {
  const employees = await prisma.employee.findMany({
    where: { companyId },
    select: { employeeId: true },
  })

  let max = 0
  const existingIds = new Set<string>()

  for (const employee of employees) {
    existingIds.add(employee.employeeId)
    const match = employee.employeeId.match(/^EMP-(\d+)$/i)
    if (!match) continue
    const value = Number(match[1])
    if (Number.isFinite(value)) {
      max = Math.max(max, value)
    }
  }

  let next = max + 1
  let candidate = `${EMPLOYEE_ID_PREFIX}${String(next).padStart(EMPLOYEE_ID_PAD, "0")}`
  while (existingIds.has(candidate)) {
    next += 1
    candidate = `${EMPLOYEE_ID_PREFIX}${String(next).padStart(EMPLOYEE_ID_PAD, "0")}`
  }

  return candidate
}

export async function GET(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request)
    if (sessionResult instanceof NextResponse) return sessionResult
    const { session } = sessionResult
    const denial = hrPermissionDenial(session, "hr.employees", "view")
    if (denial) return errorResponse(denial, 403)

    const { searchParams } = new URL(request.url)
    const active = searchParams.get("active")
    const search = searchParams.get("search")
    const position = searchParams.get("position")
    const departmentId = searchParams.get("departmentId")
    const gradeId = searchParams.get("gradeId")
    const employeeModule = searchParams.get("module")
    const { page, limit, skip } = getPaginationParams(request)

    const where: Record<string, unknown> = {
      companyId: session.user.companyId,
    }

    if (active !== null) where.isActive = active === "true"
    // Which module's staff these are. A school's office wants the people
    // assigned to SCHOOLS — the bursar, the groundsman, the nurse — and not the
    // whole company's payroll, which on a multi-vertical tenant is mostly
    // somebody else's mine. Filtering on the assignment rather than on
    // `position` is deliberate: position says what somebody does, the
    // assignment says which business they do it for, and only the second one
    // answers "show me our staff".
    if (employeeModule) {
      const requested = employeeModule
        .split(",")
        .map((value) => value.trim().toUpperCase())
        .filter((value): value is EmployeeModuleInput =>
          (EMPLOYEE_MODULE_INPUT_VALUES as readonly string[]).includes(value),
        )
        .map(normalizeEmployeeModule)
      if (requested.length > 0) {
        where.moduleAssignments = {
          some: {
            isActive: true,
            module: {
              in: requested,
            },
          },
        }
      }
    }
    if (position) {
      const requested = position
        .split(",")
        .map((value) => value.trim())
        .filter((value) => value.length > 0)
      const allowed = requested.filter((value): value is (typeof EMPLOYEE_POSITION_VALUES)[number] =>
        (EMPLOYEE_POSITION_VALUES as readonly string[]).includes(value),
      )
      if (allowed.length === 1) {
        where.position = allowed[0]
      } else if (allowed.length > 1) {
        where.position = { in: allowed }
      }
    }
    if (departmentId) where.departmentId = departmentId
    if (gradeId) where.gradeId = gradeId
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { employeeId: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { nationalIdNumber: { contains: search, mode: "insensitive" } },
      ]
    }

    const [employees, total] = await Promise.all([
      prisma.employee.findMany({
        where,
        select: {
          id: true,
          employeeId: true,
          userId: true,
          name: true,
          phone: true,
          nextOfKinName: true,
          nextOfKinPhone: true,
          passportPhotoUrl: true,
          nationalIdNumber: true,
          nationalIdDocumentUrl: true,
          villageOfOrigin: true,
          jobTitle: true,
          position: true,
          departmentId: true,
          gradeId: true,
          supervisorId: true,
          employmentType: true,
          hireDate: true,
          terminationDate: true,
          defaultCurrency: true,
          fixedSalary: true,
          bankName: true,
          bankAccountNumber: true,
          bankBranchCode: true,
          mobileMoneyProvider: true,
          mobileMoneyNumber: true,
          isActive: true,
          user: { select: { id: true, email: true, name: true, role: true, isActive: true } },
          moduleAssignments: {
            select: {
              id: true,
              module: true,
              accessRole: true,
              requiresUserAccess: true,
              isPrimary: true,
              isActive: true,
            },
            orderBy: [{ isPrimary: "desc" }, { module: "asc" }],
          },
          department: { select: { id: true, code: true, name: true } },
          grade: { select: { id: true, code: true, name: true, rank: true } },
          supervisor: { select: { id: true, employeeId: true, name: true } },
        },
        orderBy: { name: "asc" },
        skip,
        take: limit,
      }),
      prisma.employee.count({ where }),
    ])

    const employeeIds = employees.map((employee) => employee.id)
    // Salary only. `goldOwed` and `irregularOwed` used to be summed here off the
    // same rows by reading `type` — a gold row's money was in `amountUsd` while
    // `amount` held grams. Settlements answer "what does this worker have coming
    // for gold" now, and this answers it for payroll.
    const owedByEmployee = new Map<string, { salaryOwed: number }>()

    if (employeeIds.length > 0) {
      const outstandingTotals = await prisma.employeePayment.findMany({
        where: {
          employeeId: { in: employeeIds },
          status: { in: ["DUE", "PARTIAL"] },
        },
        select: {
          employeeId: true,
          amount: true,
          paidAmount: true,
        },
      })

      outstandingTotals.forEach((row) => {
        const outstanding = Math.max(
          toNumberOrZero(row.amount) - toNumberOrZero(row.paidAmount),
          0,
        )
        const current = owedByEmployee.get(row.employeeId) ?? { salaryOwed: 0 }
        current.salaryOwed += outstanding
        owedByEmployee.set(row.employeeId, current)
      })
    }

    const enrichedEmployees = employees.map((employee) => {
      const owed = owedByEmployee.get(employee.id)
      return {
        ...employee,
        salaryOwed: owed?.salaryOwed ?? 0,
      }
    })

    return successResponse(paginationResponse(enrichedEmployees, total, page, limit))
  } catch (error) {
    console.error("[API] GET /api/employees error:", error)
    return errorResponse("Failed to fetch employees")
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionResult = await validateSession(request)
    if (sessionResult instanceof NextResponse) return sessionResult
    const { session } = sessionResult
    const denial = hrPermissionDenial(session, "hr.employees", "create")
    if (denial) return errorResponse(denial, 403)

    const body = await request.json()
    const validated = employeeSchema.parse(body)

    const [department, grade, supervisor, compensationTemplate] = await Promise.all([
      validated.departmentId
        ? prisma.department.findUnique({
            where: { id: validated.departmentId },
            select: { companyId: true },
          })
        : Promise.resolve(null),
      validated.gradeId
        ? prisma.jobGrade.findUnique({
            where: { id: validated.gradeId },
            select: { companyId: true },
          })
        : Promise.resolve(null),
      validated.supervisorId
        ? prisma.employee.findUnique({
            where: { id: validated.supervisorId },
            select: { companyId: true },
          })
        : Promise.resolve(null),
      validated.compensationTemplateId
        ? prisma.compensationTemplate.findUnique({
            where: { id: validated.compensationTemplateId },
            include: {
              rules: {
                include: {
                  compensationRule: true,
                },
                orderBy: { sortOrder: "asc" },
              },
            },
          })
        : Promise.resolve(null),
    ])

    if (department && department.companyId !== session.user.companyId) {
      return errorResponse("Invalid department", 403)
    }
    if (grade && grade.companyId !== session.user.companyId) {
      return errorResponse("Invalid grade", 403)
    }
    if (supervisor && supervisor.companyId !== session.user.companyId) {
      return errorResponse("Invalid supervisor", 403)
    }
    if (compensationTemplate && compensationTemplate.companyId !== session.user.companyId) {
      return errorResponse("Invalid compensation template", 403)
    }
    if (compensationTemplate && !compensationTemplate.isActive) {
      return errorResponse("Selected compensation template is inactive", 400)
    }
    if (compensationTemplate && !ensureApproverRole(session)) {
      return errorResponse(
        "Only managers and superadmins can apply compensation templates during onboarding",
        403,
      )
    }

    const sessionWorkspaceProfile = resolveWorkspaceProfileForRoles({
      workspaceProfile: (session.user as { workspaceProfile?: string }).workspaceProfile,
      enabledFeatures: (session.user as { enabledFeatures?: string[] }).enabledFeatures,
    })
    const moduleAssignments =
      validated.moduleAssignments && validated.moduleAssignments.length > 0
        ? validated.moduleAssignments
        : [{ module: "HR" as const, isPrimary: true, isActive: true }]
    const allowedModules = new Set(ALLOWED_MODULES_BY_WORKSPACE[sessionWorkspaceProfile])
    const normalizedModuleAssignments = Array.from(
      new Map(
        moduleAssignments.map((assignment, index) => [
          normalizeEmployeeModule(assignment.module),
          {
            ...assignment,
            module: normalizeEmployeeModule(assignment.module),
            isPrimary: assignment.isPrimary ?? (index === 0 || assignment.module === "HR"),
            isActive: assignment.isActive ?? true,
            requiresUserAccess:
              assignment.requiresUserAccess ??
              ((validated.createUserAccount ?? false) || Boolean(validated.linkUserId)),
            accessRole: toUserRoleOrNull(assignment.accessRole) ?? undefined,
          },
        ]),
      ).values(),
    ).filter((assignment) => allowedModules.has(assignment.module))

    if (normalizedModuleAssignments.length === 0) {
      normalizedModuleAssignments.push({
        module: "HR",
        isPrimary: true,
        isActive: true,
        requiresUserAccess:
          (validated.createUserAccount ?? false) || Boolean(validated.linkUserId),
        accessRole: undefined,
      })
    }

    let primaryAssignment = normalizedModuleAssignments.find((assignment) => assignment.isPrimary)
    if (!primaryAssignment) {
      primaryAssignment = normalizedModuleAssignments[0]
      if (primaryAssignment) {
        primaryAssignment.isPrimary = true
      }
    }

    const primaryModule = primaryAssignment?.module ?? "HR"
    const moduleWorkspaceProfile = resolveWorkspaceProfileForEmployeeModule({
      primaryModule,
      workspaceProfile: sessionWorkspaceProfile,
      enabledFeatures: (session.user as { enabledFeatures?: string[] }).enabledFeatures,
    })
    const allowedRoles = new Set(
      getAllowedUserRolesForWorkspace({
        workspaceProfile: moduleWorkspaceProfile,
        enabledFeatures: (session.user as { enabledFeatures?: string[] }).enabledFeatures,
      }),
    )
    const allowedPositions = new Set(
      getEmployeePositionOptions({
        workspaceProfile: moduleWorkspaceProfile,
        enabledFeatures: (session.user as { enabledFeatures?: string[] }).enabledFeatures,
      }).map((option) => option.value),
    )
    const defaultPosition = getDefaultEmployeePosition({
      workspaceProfile: moduleWorkspaceProfile,
      enabledFeatures: (session.user as { enabledFeatures?: string[] }).enabledFeatures,
    })

    if (validated.position && !allowedPositions.has(validated.position)) {
      return errorResponse("Selected position is not available for the chosen primary module", 400)
    }

    if (validated.createUserAccount && validated.linkUserId) {
      return errorResponse(
        "Choose either creating a new user account or linking an existing user, not both",
        400,
      )
    }

    if (validated.linkUserId) {
      if (session.user.role !== "SUPERADMIN") {
        return errorResponse("Only superadmins can link user accounts during onboarding", 403)
      }
      const linkTarget = await prisma.user.findUnique({
        where: { id: validated.linkUserId },
        select: {
          id: true,
          companyId: true,
          employeeProfile: { select: { id: true } },
        },
      })
      if (!linkTarget || linkTarget.companyId !== session.user.companyId) {
        return errorResponse("Selected user was not found in this company", 404)
      }
      if (linkTarget.employeeProfile) {
        return errorResponse("Selected user is already linked to another employee", 409)
      }
    }

    const requestedUserRole = toUserRoleOrNull(validated.userRole)
    if (validated.createUserAccount) {
      if (session.user.role !== "SUPERADMIN") {
        return errorResponse("Only superadmins can provision linked user accounts during onboarding", 403)
      }
      if (!validated.userEmail || !validated.userPassword || !requestedUserRole) {
        return errorResponse("Linked user email, password, and role are required", 400)
      }
      if (!allowedRoles.has(requestedUserRole)) {
        return errorResponse("Selected user role is not available for the chosen primary module", 400)
      }
      const existingUser = await prisma.user.findFirst({
        where: { email: { equals: validated.userEmail.trim(), mode: "insensitive" } },
        select: { id: true },
      })
      if (existingUser) {
        return errorResponse("A user with this email already exists", 409)
      }
    }

    for (const assignment of normalizedModuleAssignments) {
      if (assignment.accessRole && !allowedRoles.has(assignment.accessRole)) {
        return errorResponse("Selected module access role is not available for the chosen primary module", 400)
      }
    }

    const employeeId = await generateEmployeeId(session.user.companyId)
    const hireDate = validated.hireDate ? new Date(validated.hireDate) : undefined
    const terminationDate = validated.terminationDate
      ? new Date(validated.terminationDate)
      : undefined

    const result = await prisma.$transaction(async (tx) => {
      let linkedUserId: string | undefined = validated.linkUserId
      if (validated.createUserAccount && validated.userEmail && validated.userPassword && requestedUserRole) {
        const passwordHash = await bcrypt.hash(validated.userPassword, 12)
        const user = await tx.user.create({
          data: {
            companyId: session.user.companyId,
            name: validated.name,
            email: validated.userEmail.trim().toLowerCase(),
            password: passwordHash,
            role: requestedUserRole as Prisma.UserCreateInput["role"],
            isActive: validated.isActive ?? true,
            phone: validated.phone,
          },
          select: { id: true },
        })
        linkedUserId = user.id
      }

      const createdEmployee = await tx.employee.create({
        data: {
          employeeId,
          userId: linkedUserId,
          name: validated.name,
          phone: validated.phone,
          nextOfKinName: validated.nextOfKinName,
          nextOfKinPhone: validated.nextOfKinPhone,
          passportPhotoUrl: validated.passportPhotoUrl,
          nationalIdNumber: validated.nationalIdNumber,
          nationalIdDocumentUrl: validated.nationalIdDocumentUrl,
          villageOfOrigin: validated.villageOfOrigin,
          jobTitle: validated.jobTitle?.trim() || undefined,
          position: validated.position ?? defaultPosition,
          departmentId: validated.departmentId,
          gradeId: validated.gradeId,
          supervisorId: validated.supervisorId,
          employmentType: validated.employmentType ?? "FULL_TIME",
          hireDate,
          terminationDate,
          dateOfBirth: validated.dateOfBirth ? new Date(validated.dateOfBirth) : undefined,
          hasDisability: validated.hasDisability ?? false,
          taxNumber: validated.taxNumber,
          nssaNumber: validated.nssaNumber,
          taxStatus: validated.taxStatus ?? "STANDARD",
          bankName: validated.bankName,
          bankAccountNumber: validated.bankAccountNumber,
          bankBranchCode: validated.bankBranchCode,
          mobileMoneyProvider: validated.mobileMoneyProvider,
          mobileMoneyNumber: validated.mobileMoneyNumber,
          defaultCurrency: validated.defaultCurrency ?? "USD",
          isActive: validated.isActive ?? true,
          companyId: session.user.companyId,
          moduleAssignments: {
            create: normalizedModuleAssignments.map((assignment) => ({
              company: { connect: { id: session.user.companyId } },
              module: assignment.module as unknown as EmployeeModule,
              accessRole: assignment.accessRole,
              requiresUserAccess: assignment.requiresUserAccess,
              isPrimary: assignment.isPrimary,
              isActive: assignment.isActive,
            })),
          },
        },
      })

      if (validated.monthlyAmount !== undefined && validated.monthlyAmount > 0) {
        await tx.fixedSalary.create({
          data: {
            employeeId: createdEmployee.id,
            monthlyAmount: validated.monthlyAmount,
            currency: validated.defaultCurrency ?? "USD",
            isActive: true,
          },
        })

        if (!compensationTemplate) {
          const now = new Date()
          await tx.compensationProfile.create({
            data: {
              employeeId: createdEmployee.id,
              baseAmount: validated.monthlyAmount,
              currency: validated.defaultCurrency ?? "USD",
              effectiveFrom: hireDate ?? now,
              status: "ACTIVE",
              workflowStatus: "APPROVED",
              notes: "Initial monthly salary.",
              createdById: session.user.id,
              submittedById: session.user.id,
              approvedById: session.user.id,
              submittedAt: now,
              approvedAt: now,
            },
          })
        }
      }

      if (!compensationTemplate) {
        return {
          employee: createdEmployee,
          linkedUserId: linkedUserId ?? null,
          moduleAssignmentsCreated: normalizedModuleAssignments.length,
          compensationTemplateApplied: null,
        }
      }

      const now = new Date()
      const profile = await tx.compensationProfile.create({
        data: {
          employeeId: createdEmployee.id,
          baseAmount: compensationTemplate.baseAmount,
          currency: compensationTemplate.currency || createdEmployee.defaultCurrency,
          effectiveFrom: hireDate ?? now,
          status: "ACTIVE",
          workflowStatus: "APPROVED",
          notes: `Auto-applied from template ${compensationTemplate.name}.`,
          createdById: session.user.id,
          submittedById: session.user.id,
          approvedById: session.user.id,
          submittedAt: now,
          approvedAt: now,
        },
      })

      let rulesCreated = 0
      for (const templateRule of compensationTemplate.rules) {
        const sourceRule = templateRule.compensationRule
        await tx.compensationRule.create({
          data: {
            companyId: session.user.companyId,
            name: `${sourceRule.name} - ${createdEmployee.employeeId}`,
            type: sourceRule.type,
            calcMethod: sourceRule.calcMethod,
            value: sourceRule.value,
            cap: sourceRule.cap,
            taxable: sourceRule.taxable,
            currency: sourceRule.currency,
            isActive: sourceRule.isActive,
            workflowStatus: "APPROVED",
            employeeId: createdEmployee.id,
            createdById: session.user.id,
            submittedById: session.user.id,
            approvedById: session.user.id,
            submittedAt: now,
            approvedAt: now,
          },
        })
        rulesCreated += 1
      }

      return {
        employee: createdEmployee,
        linkedUserId: linkedUserId ?? null,
        moduleAssignmentsCreated: normalizedModuleAssignments.length,
        compensationTemplateApplied: {
          id: compensationTemplate.id,
          name: compensationTemplate.name,
          profileId: profile.id,
          rulesCreated,
        },
      }
    })
    if (result.linkedUserId) await repriceCompany(session.user.companyId)

    return successResponse(result, 201)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("Validation failed", 400, error.issues)
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const target = Array.isArray(error.meta?.target)
        ? error.meta.target.join(",")
        : ""
      if (target.includes("nationalIdNumber")) {
        return errorResponse(
          "National ID number already exists for this company",
          409,
        )
      }
      if (target.includes("userId")) {
        return errorResponse(
          "Selected user is already linked to another employee",
          409,
        )
      }
      return errorResponse("Employee data conflicts with an existing record", 409)
    }
    console.error("[API] POST /api/employees error:", error)
    return errorResponse("Failed to create employee")
  }
}
