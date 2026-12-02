/**
 * The setup read model (SU-Principles 05: done is read from the data),
 * against a real Postgres. Every step's done is a constraint the records
 * hold — a paired till, an approved run, an allocated receipt — and a
 * mocked client would prove the mock, not the read.
 *
 * Run: npx vitest run lib/setup/tracks.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";

import { prisma } from "@/lib/prisma";
import { readSetup, readTrack, setupTrack } from "./tracks";

const suite = crypto.randomUUID().slice(0, 8);
let companyId: string;

beforeAll(async () => {
  const company = await prisma.company.create({
    data: {
      id: `setup-${suite}`,
      name: `Setup ${suite}`,
      slug: `setup-${suite}`,
      tenantStatus: "ACTIVE",
      workspaceProfile: "GENERAL",
      product: "CORELITH",
      isProvisioned: true,
      payrollCycle: "MONTHLY",
    },
  });
  companyId = company.id;
});

afterAll(async () => {
  // The counts' own records go with the company (every relation cascades).
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
});

/** Nothing exists yet: every step is not done, and the blockers say so. */
describe("an empty workspace", () => {
  it("reads every track as not started, with the board's labels and estimates", async () => {
    const states = await readSetup(companyId);
    expect(states.map((state) => state.id)).toEqual([
      "shop",
      "payroll",
      "school",
      "gold",
      "workshop",
      "sales",
      "general",
    ]);
    // The board's own words, per track (SU-Map).
    expect(states.map((state) => state.label)).toEqual([
      "Shop",
      "Payroll",
      "School",
      "Gold mine",
      "Workshop",
      "Sales",
      "Stock and finance",
    ]);
    expect(states.every((state) => state.done)).toBe(false);
    // The estimates the Start board draws: Shop 6 steps 18 min, Payroll 5 · 20.
    const shop = states.find((state) => state.id === "shop")!;
    expect(shop.steps.length).toBe(6);
    expect(shop.minutes).toBe(18);
    expect(shop.firstTrade).toBe("The first sale at a till");
    const payroll = states.find((state) => state.id === "payroll")!;
    expect(payroll.steps.length).toBe(5);
    expect(payroll.minutes).toBe(20);
    // Next names the first step that is not done (SU-Resume).
    expect(shop.next?.label).toBe("Shop type");
  });

  it("says what blocks the payroll, in the board's words", async () => {
    const payroll = await readTrack(companyId, setupTrack("payroll")!);
    const cycle = payroll.steps.find((step) => step.id === "cycle")!;
    expect(cycle.blocked).toEqual({ reason: "Statutory tables not on file", who: "an accountant" });
    const payOut = payroll.steps.find((step) => step.id === "pay-out")!;
    expect(payOut.blocked).toEqual({ reason: "Needs a second person", who: "a manager" });
  });
});

/** The records exist: the steps tick themselves (rule 05). */
describe("a workspace with records", () => {
  it("ticks the shop's steps as its records appear", async () => {
    // A shop profile with a site: Shop type, Your shop.
    const site = await prisma.site.create({
      data: { name: "The shop", code: "SHOP", companyId },
    });
    await prisma.retailShopProfile.create({
      data: { companyId, defaultSiteId: site.id },
    });
    let shop = await readTrack(companyId, setupTrack("shop")!);
    expect(shop.steps.find((step) => step.id === "shop-type")?.done).toBe(true);
    expect(shop.steps.find((step) => step.id === "your-shop")?.done).toBe(true);
    expect(shop.next?.label).toBe("Products and prices");

    // A priced product: Products and prices.
    const list = await prisma.priceList.create({
      data: {
        companyId,
        name: "Shop prices",
        kind: "STANDARD",
        isDefault: true,
        currency: "USD",
        state: "ON",
        audience: "EVERYONE",
        taxInclusive: true,
        whenKind: "ALWAYS",
      },
    });
    const product = await prisma.product.create({
      data: {
        companyId,
        code: "OIL-2L",
        name: "Cooking oil 2 L",
        kind: "GOODS",
        unit: "EACH",
        standardPrice: 4.5,
        defaultTaxRate: 0,
      },
    });
    await prisma.productPrice.create({
      data: { companyId, priceListId: list.id, productId: product.id, unitPrice: 4.5 },
    });
    shop = await readTrack(companyId, setupTrack("shop")!);
    expect(shop.steps.find((step) => step.id === "products")?.done).toBe(true);

    // A paired till: Tills and payments — and the PIN step's blocker lifts.
    const register = await prisma.retailRegister.create({
      data: {
        companyId,
        code: "TILL-1",
        name: "Till 1",
        siteId: site.id,
        deviceKind: "BROWSER",
      },
    });
    const cashier = await prisma.user.create({
      data: {
        email: `cashier-${suite}@shop.test`,
        name: "Farai Dube",
        role: "CLERK",
        companyId,
      },
    });
    await prisma.retailDevice.create({
      data: {
        companyId,
        registerId: register.id,
        kind: "BROWSER",
        label: "Till 1",
        keyHash: `kh-${suite}`,
        pairedById: cashier.id,
      },
    });
    shop = await readTrack(companyId, setupTrack("shop")!);
    expect(shop.steps.find((step) => step.id === "tills")?.done).toBe(true);
    expect(shop.steps.find((step) => step.id === "staff")?.blocked).toBeNull();

    // A cashier's PIN: Staff and PINs.
    await prisma.retailTillPin.create({
      data: { companyId, userId: cashier.id, pinHash: "x" },
    });
    shop = await readTrack(companyId, setupTrack("shop")!);
    expect(shop.steps.find((step) => step.id === "staff")?.done).toBe(true);
  });

  it("ticks a deal that has left New", async () => {
    // People: a user with sales rights.
    await prisma.user.create({
      data: {
        email: `sales-${suite}@shop.test`,
        name: "Ruvimbo Chari",
        role: "SALES_EXEC",
        companyId,
      },
    });
    // Pipeline with two stages, a customer, and a deal in the second.
    const pipeline = await prisma.crmPipeline.create({
      data: { companyId, name: "Sales", isActive: true, isDefault: true },
    });
    await prisma.crmPipelineStage.create({
      data: { companyId, pipelineId: pipeline.id, name: "New", position: 0, status: "OPEN", probability: 10 },
    });
    const won = await prisma.crmPipelineStage.create({
      data: { companyId, pipelineId: pipeline.id, name: "Won", position: 1, status: "WON", probability: 100 },
    });
    await prisma.customer.create({
      data: { companyId, name: "Chipo Traders" },
    });
    const client = await prisma.crmClient.create({
      data: {
        companyId,
        clientNo: `C-${suite}`,
        name: "Chipo Traders",
        companyType: "CUSTOMER",
      },
    });
    await prisma.crmDeal.create({
      data: {
        companyId,
        dealNo: `D-${suite}`,
        title: "Bulk order",
        clientId: client.id,
        pipelineId: pipeline.id,
        stageId: won.id,
        status: "OPEN",
        currency: "USD",
      },
    });
    const sales = await readTrack(companyId, setupTrack("sales")!);
    expect(sales.steps.map((step) => step.done)).toEqual([true, true, true, true]);
    expect(sales.done).toBe(true);
  });

  it("reads a pour once the mine's records exist", async () => {
    const gold = await readTrack(companyId, setupTrack("gold")!);
    expect(gold.done).toBe(false);
    expect(gold.steps.find((step) => step.id === "witnesses")?.blocked?.reason).toBe(
      "Fewer than two different witnesses",
    );

    // Two witnesses, a price, a pour — the witnesses are the mine's people.
    const people = await prisma.user.findMany({ where: { companyId } });
    const owner = await prisma.user.create({
      data: {
        email: `owner-${suite}@shop.test`,
        name: "Tapiwa Mlambo",
        role: "SUPERADMIN",
        companyId,
      },
    });
    const operator = await prisma.user.create({
      data: {
        email: `op-${suite}@shop.test`,
        name: "Tawanda Moyo",
        role: "OPERATOR",
        companyId,
      },
    });
    const goldSite = await prisma.site.create({
      data: { name: "Redwing", code: "RW", companyId },
    });
    const employee = async (userId: string, name: string) =>
      prisma.employee.create({
        data: {
          companyId,
          employeeId: `E-${userId.slice(0, 8)}`,
          name,
          userId,
          phone: "0770000000",
          nextOfKinName: "Kin",
          nextOfKinPhone: "0770000001",
          passportPhotoUrl: "",
          villageOfOrigin: "Harare",
        },
      });
    const witness1 = await employee(owner.id, "Tapiwa Mlambo");
    const witness2 = await employee(operator.id, "Tawanda Moyo");
    void people;
    await prisma.goldPrice.create({
      data: {
        companyId,
        effectiveDate: new Date(),
        priceUsdPerGram: 98.5,
        createdById: owner.id,
      },
    });
    await prisma.goldPour.create({
      data: {
        companyId,
        pourBarId: `PB-${suite}`,
        pourDate: new Date(),
        siteId: goldSite.id,
        sourceType: "PRODUCTION",
        grossWeight: 12.5,
        witness1Id: witness1.id,
        witness2Id: witness2.id,
        storageLocation: "Safe",
      },
    });
    const after = await readTrack(companyId, setupTrack("gold")!);
    expect(after.steps.find((step) => step.id === "witnesses")?.done).toBe(true);
    expect(after.steps.find((step) => step.id === "gold-price")?.done).toBe(true);
    expect(after.steps.find((step) => step.id === "first-pour")?.done).toBe(true);
    expect(after.done).toBe(true);
  });
});