/**
 * The retail track's setup writes (SU-Retail-2/3/4/5), against a real
 * Postgres. Every write is a record the step's own done-when reads — a
 * priced product, a paired till, a hashed PIN, a test sale that stays out
 * of the books — and a mocked client would prove the mock, not the write.
 *
 * Run: DATABASE_URL_TEST="postgresql://huchu:huchu@localhost:54329/huchu_test" \
 *   npx vitest run lib/setup/retail-steps.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import bcrypt from "bcryptjs";

import { prisma } from "@/lib/prisma";
import { ringTestSale, writeStaffPin, writeStarterProducts, writeTill } from "./retail-steps";

const suite = crypto.randomUUID().slice(0, 8);
let companyId: string;

beforeAll(async () => {
  const company = await prisma.company.create({
    data: {
      id: `retail-${suite}`,
      name: `Retail ${suite}`,
      slug: `retail-${suite}`,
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
  // Every write's own record goes with the company (every relation cascades).
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
});

/** 3 · Products and prices (SU-Retail-2). */
describe("writeStarterProducts", () => {
  it("creates a default price list, a product per item, and a price on the priced one", async () => {
    const out = await writeStarterProducts(companyId, {
      items: [
        { name: "Cooking oil 2 L", barcode: "6001234500012", unit: "each", price: 4.2 },
        { name: "Maize meal 10 kg", barcode: "6001234500029", unit: "each" },
      ],
    });
    expect(out.created).toBe(2);
    // Done when (the board's own): one product has a price.
    expect(out.priced).toBe(1);

    const list = await prisma.priceList.findFirst({ where: { companyId, isDefault: true } });
    expect(list).not.toBeNull();

    const oil = await prisma.product.findFirst({ where: { companyId, name: "Cooking oil 2 L" } });
    expect(oil).not.toBeNull();
    expect(oil?.barcode).toBe("6001234500012");

    const price = await prisma.productPrice.findFirst({
      where: { companyId, productId: oil!.id },
    });
    expect(price?.unitPrice.toString()).toBe("4.2");
    expect(price?.priceListId).toBe(list!.id);

    // A row without a price is listed, not priced (the blocked-by's own words).
    const meal = await prisma.product.findFirst({ where: { companyId, name: "Maize meal 10 kg" } });
    expect(meal).not.toBeNull();
    const mealPrice = await prisma.productPrice.findFirst({ where: { companyId, productId: meal!.id } });
    expect(mealPrice).toBeNull();
  });

  it("keeps the first set when called again with the same rows", async () => {
    const before = await prisma.product.count({ where: { companyId } });
    const out = await writeStarterProducts(companyId, {
      items: [
        { name: "Cooking oil 2 L", barcode: "6001234500012", unit: "each", price: 4.2 },
        { name: "Sugar 2 kg", barcode: "6001234500036", unit: "each", price: 3.1 },
      ],
    });
    // The oil already exists and keeps its row; only the sugar is new.
    expect(out.created).toBe(1);
    const after = await prisma.product.count({ where: { companyId } });
    expect(after).toBe(before + 1);
  });
});

/** 4 · Tills and payments (SU-Retail-3). */
describe("writeTill", () => {
  it("creates a register, pairs a device to it, and writes the payment settings", async () => {
    const owner = await prisma.user.create({
      data: {
        email: `owner-${suite}@shop.test`,
        name: "Tapiwa Mlambo",
        role: "SUPERADMIN",
        companyId,
      },
    });

    const out = await writeTill(companyId, {
      name: "Till 1",
      pairedById: owner.id,
      methods: { cashUsd: true, cashZig: false, card: false, ecocash: true, ecocashMerchantCode: "771234" },
    });
    expect(out.name).toBe("Till 1");

    const register = await prisma.retailRegister.findUnique({ where: { id: out.registerId } });
    expect(register?.deviceKind).toBe("BROWSER");

    // Done when: a till is paired — the device is joined and never unpaired.
    const device = await prisma.retailDevice.findFirst({ where: { companyId, registerId: out.registerId } });
    expect(device).not.toBeNull();
    expect(device?.unpairedAt).toBeNull();
    expect(device?.pairedById).toBe(owner.id);

    const settings = await prisma.retailPaymentSettings.findUnique({ where: { companyId } });
    expect(settings?.takeCashUsd).toBe(true);
    expect(settings?.takeCashZig).toBe(false);
    expect(settings?.takeCard).toBe(false);
    expect(settings?.takeEcocash).toBe(true);
    expect(settings?.ecocashMerchantCode).toBe("771234");

    // A second till does not crash, and keeps the settings (an upsert).
    const second = await writeTill(companyId, { name: "Till 2", pairedById: owner.id });
    expect(second.registerId).not.toBe(out.registerId);
    const settingsAfter = await prisma.retailPaymentSettings.findUnique({ where: { companyId } });
    expect(settingsAfter?.ecocashMerchantCode).toBe("771234");
  });
});

/** 5 · Staff and PINs (SU-Retail-4). */
describe("writeStaffPin", () => {
  it("creates a person and their PIN, hashed with the till's own bcrypt", async () => {
    const owner = await prisma.user.findFirst({ where: { companyId, role: "SUPERADMIN" } });
    const out = await writeStaffPin(companyId, {
      person: { name: "Farai Dube", role: "CLERK" },
      pin: "4913",
      issuedById: owner!.id,
    });

    const person = await prisma.user.findUnique({ where: { id: out.userId } });
    expect(person?.name).toBe("Farai Dube");
    expect(person?.role).toBe("CLERK");

    const pin = await prisma.retailTillPin.findUnique({ where: { userId: out.userId } });
    expect(pin).not.toBeNull();
    // The digits are hashed, never stored (SET-04): bcrypt, the till's own cost.
    expect(pin?.pinHash).not.toBe("4913");
    expect(await bcrypt.compare("4913", pin!.pinHash)).toBe(true);
    expect(pin?.mustChange).toBe(true);
  });
});

/** 6 · A test sale (SU-Retail-4/5, rule 06). */
describe("ringTestSale", () => {
  it("records an isTest sale with the priced totals and the change, and writes no journal", async () => {
    const oil = await prisma.product.findFirst({ where: { companyId, name: "Cooking oil 2 L" } });
    expect(oil).not.toBeNull();
    const sugar = await prisma.product.findFirst({ where: { companyId, name: "Sugar 2 kg" } });
    expect(sugar).not.toBeNull();

    const journalsBefore = await prisma.journalEntry.count({ where: { companyId } });
    const postingRunsBefore = await prisma.retailPostingRun.count({ where: { companyId } });

    const out = await ringTestSale(companyId, {
      lines: [
        { productId: oil!.id, quantity: 1 },
        { productId: sugar!.id, quantity: 2 },
      ],
      cashGiven: 10,
    });

    // 4.20 + 2 × 3.10 = 10.40; change 10.00 − 10.40 is nothing to hand back.
    expect(out.total.toString()).toBe("10.4");
    expect(out.change.toString()).toBe("0");

    const sale = await prisma.retailSale.findUnique({
      where: { id: out.saleId },
      include: { lines: true },
    });
    // Rule 06: a test sale says it is a test and never reaches the books.
    expect(sale?.isTest).toBe(true);
    expect(sale?.saleType).toBe("SALE");
    expect(sale?.totalAmount.toString()).toBe("10.4");
    expect(sale?.tenderedAmount?.toString()).toBe("10");
    expect(sale?.changeAmount?.toString()).toBe("0");
    expect(sale?.lines.length).toBe(2);
    for (const line of sale?.lines ?? []) {
      expect(line.companyId).toBe(companyId);
      expect(line.inventoryItemId).toBeTruthy();
    }

    // The board's own figure (SU-Retail-4): one oil at 4.20, cash 5.00, change 0.80.
    const slip = await ringTestSale(companyId, {
      lines: [{ productId: oil!.id, quantity: 1 }],
      cashGiven: 5,
    });
    expect(slip.total.toString()).toBe("4.2");
    expect(slip.change.toString()).toBe("0.8");

    // No journal, no posting run: the books never see it (rule 06).
    expect(await prisma.journalEntry.count({ where: { companyId } })).toBe(journalsBefore);
    expect(await prisma.retailPostingRun.count({ where: { companyId } })).toBe(postingRunsBefore);
  });
});