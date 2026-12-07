/**
 * The owner adds a person from Who does what: the account and the mill groups
 * together, with the sign-in role following the groups; and each person's
 * sidebar is trimmed to the core pages their groups use.
 */
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getUserFeatureOverrideMap } from "@/lib/platform/user-entitlements";
import { prisma } from "@/lib/prisma";
import { makeEmployee } from "../testing/fixture";

import { CORE_FEATURES_USED, setMillGroups } from "./membership";
import { MILL_GROUP_CODES } from "./groups";
import { alignCoreRole, coreRoleFor, createMillPerson } from "./people";

const run = Date.now().toString(36);
let companyId = "";
let ownerId = "";
const workspace = { workspaceProfile: "GENERAL", enabledFeatures: ["milling.home", "stores.inventory"] };
const owner = () => ({ id: ownerId, role: "SUPERADMIN" });
const add = (over: Partial<Parameters<typeof createMillPerson>[1]> = {}) =>
  createMillPerson(prisma, { companyId, actor: owner(), workspace, name: "Chipo Marketing", email: `chipo-${run}@x.test`, password: "temporary-1", groups: ["MARKETING"], ...over });
const TRIMMED = ["hr.employees", "hr.attendance", "reports.dashboard", "reports.stores-movements", "stores.dashboard", "stores.inventory", "stores.issue", "stores.movements", "stores.receive"];

beforeAll(async () => {
  companyId = (await prisma.company.create({ data: { name: `People ${run}`, slug: `people-${run}`, tenantStatus: "ACTIVE" } })).id;
  ownerId = (await prisma.user.create({ data: { name: "Owner", email: `owner-${run}@x.test`, role: "SUPERADMIN", companyId } })).id;
  // A workspace that has these core pages, as a mill's does.
  for (const key of TRIMMED) {
    const feature = await prisma.platformFeature.upsert({ where: { key }, update: { isActive: true }, create: { key, name: key, domain: "core", defaultEnabled: true, isActive: true } });
    await prisma.companyFeatureFlag.create({ data: { companyId, featureId: feature.id, isEnabled: true } });
  }
});
afterAll(async () => {
  await prisma.userFeatureFlag.deleteMany({ where: { user: { companyId } } });
  await prisma.companyFeatureFlag.deleteMany({ where: { companyId } });
  await prisma.millingGroupMember.deleteMany({ where: { companyId } });
  await prisma.provisioningEvent.deleteMany({ where: { companyId } }).catch(() => undefined);
  await prisma.platformAuditEvent.deleteMany({ where: { companyId } });
  await prisma.employee.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
});

describe("the sign-in role follows the groups", () => {
  it("gives accounting the finance role, management the manager role, everyone else a clerk's", () => {
    expect(coreRoleFor(["ACCOUNTANT"])).toBe("FINANCE_OFFICER");
    expect(coreRoleFor(["AUDITOR"])).toBe("FINANCE_OFFICER");
    expect(coreRoleFor(["MANAGEMENT"])).toBe("MANAGER");
    expect(coreRoleFor(["MARKETING", "ACCOUNTANT"])).toBe("FINANCE_OFFICER");
    for (const group of ["MARKETING", "SALES_REP", "DRIVER", "STORES", "SECURITY", "QUALITY"] as const) expect(coreRoleFor([group])).toBe("CLERK");
  });

  it("is decided for every group", () => {
    expect(Object.keys(CORE_FEATURES_USED).sort()).toEqual([...MILL_GROUP_CODES].sort());
  });
});

describe("adding a person", () => {
  it("moves a Sales Rep sign-in, which core pins to the CRM, to the role its groups call for", async () => {
    const pinned = await prisma.user.create({ data: { name: "Pinned Rep", email: `pinned-${run}@x.test`, role: "SALES_REP", companyId } });
    await setMillGroups(prisma, { companyId, actorId: ownerId, userId: pinned.id, groups: ["SALES_REP"] });
    expect(await alignCoreRole(prisma, { companyId, actorId: ownerId, userId: pinned.id, groups: ["SALES_REP"] })).toEqual({ from: "SALES_REP", to: "CLERK" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: pinned.id } })).role).toBe("CLERK");
    // Already usable: untouched.
    expect(await alignCoreRole(prisma, { companyId, actorId: ownerId, userId: pinned.id, groups: ["SALES_REP"] })).toBeNull();
    // A non-owner never hands out more than Clerk.
    const other = await prisma.user.create({ data: { name: "Other Rep", email: `other-${run}@x.test`, role: "SALES_REP", companyId } });
    const admin = await prisma.user.create({ data: { name: "Admin", email: `admin-${run}@x.test`, role: "CLERK", companyId } });
    expect(await alignCoreRole(prisma, { companyId, actorId: admin.id, userId: other.id, groups: ["MANAGEMENT"] })).toEqual({ from: "SALES_REP", to: "CLERK" });
  });

  it("makes the account and its groups together, with the password kept hashed", async () => {
    const person = await add();
    expect([person.role, person.groups]).toEqual(["CLERK", ["MARKETING"]]);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: person.id } });
    expect(stored.password).not.toBe("temporary-1");
    expect(await bcrypt.compare("temporary-1", stored.password!)).toBe(true);
    expect((await prisma.millingGroupMember.findMany({ where: { userId: person.id } })).map((row) => row.groupCode)).toEqual(["MARKETING"]);
    expect(await prisma.provisioningEvent.count({ where: { companyId, eventType: "USER_CREATE" } })).toBe(1);
  });

  it("gives an HR employee a sign-in: their name is used and the record is linked, once", async () => {
    const employee = await makeEmployee(companyId, "Stella Tsaurai");
    const person = await add({ name: "", employeeId: employee.id, email: `stella-${run}@x.test`, groups: ["SALES_REP"] });
    expect(person.name).toBe("Stella Tsaurai");
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).userId).toBe(person.id);
    await expect(add({ name: "", employeeId: employee.id, email: `stella2-${run}@x.test`, groups: ["SALES_REP"] })).rejects.toThrow(/already has a sign-in/);
  });

  it("is for the owner and a manager; a manager cannot hand out the groups that need a higher sign-in role", async () => {
    await expect(add({ actor: { id: ownerId, role: "FINANCE_OFFICER" }, email: `f-${run}@x.test` })).rejects.toThrow("Only the owner or a manager");
    await expect(add({ actor: { id: ownerId, role: "CLERK" }, email: `c-${run}@x.test` })).rejects.toThrow("Only the owner or a manager");
    const made = await add({ actor: { id: ownerId, role: "MANAGER" }, email: `m-${run}@x.test`, groups: ["SALES_REP"] });
    expect(made.role).toBe("CLERK");
    for (const groups of [["MANAGEMENT"], ["ACCOUNTANT"], ["AUDITOR"]]) {
      await expect(add({ actor: { id: ownerId, role: "MANAGER" }, email: `m2-${run}@x.test`, groups })).rejects.toThrow("Only the owner can add someone");
    }
  });

  it("refuses a name, email, password or group that will not do", async () => {
    await expect(add({ email: `chipo-${run}@x.test` })).rejects.toThrow("already has an account");
    await expect(add({ email: `CHIPO-${run}@X.TEST` })).rejects.toThrow("already has an account");
    await expect(add({ email: "nobody" })).rejects.toThrow("working email");
    await expect(add({ email: `a-${run}@x.test`, password: "short" })).rejects.toThrow("8 characters");
    await expect(add({ email: `b-${run}@x.test`, name: "C" })).rejects.toThrow("full name");
    await expect(add({ email: `c-${run}@x.test`, groups: [] })).rejects.toThrow("at least one group");
    await expect(add({ email: `d-${run}@x.test`, groups: ["WIZARD"] })).rejects.toThrow("at least one group");
  });

  it("holds several groups at once", async () => {
    const person = await add({ email: `two-${run}@x.test`, groups: ["ACCOUNTANT", "MARKETING"] });
    expect([person.role, [...person.groups].sort()]).toEqual(["FINANCE_OFFICER", ["ACCOUNTANT", "MARKETING"]]);
  });
});

describe("each person sees only what they work with", () => {
  const overrides = async (email: string) => {
    const user = await prisma.user.findFirstOrThrow({ where: { companyId, email } });
    return { userId: user.id, map: await getUserFeatureOverrideMap(user.id) };
  };

  it("switches off the core pages a marketing agent has no use for", async () => {
    const { map } = await overrides(`chipo-${run}@x.test`);
    for (const key of TRIMMED) expect(map.get(key), key).toBe(false);
  });

  it("leaves stores their own pages, and brings the rest back when their groups change", async () => {
    const stores = await add({ email: `stores-${run}@x.test`, name: "Tinashe Stores", groups: ["STORES"] });
    const before = (await overrides(`stores-${run}@x.test`)).map;
    for (const key of ["stores.inventory", "stores.movements", "stores.receive", "stores.issue", "stores.dashboard"]) expect(before.has(key), key).toBe(false);
    for (const key of ["hr.employees", "hr.attendance"]) expect(before.get(key), key).toBe(false);
    await setMillGroups(prisma, { companyId, actorId: ownerId, userId: stores.id, groups: ["MARKETING"] });
    expect((await overrides(`stores-${run}@x.test`)).map.get("stores.inventory")).toBe(false);
    await setMillGroups(prisma, { companyId, actorId: ownerId, userId: stores.id, groups: [] });
    expect((await overrides(`stores-${run}@x.test`)).map.size).toBe(0);
  });

  it("never trims the owner", async () => {
    await setMillGroups(prisma, { companyId, actorId: ownerId, userId: ownerId, groups: ["MARKETING"] });
    expect((await getUserFeatureOverrideMap(ownerId)).size).toBe(0);
  });
});
