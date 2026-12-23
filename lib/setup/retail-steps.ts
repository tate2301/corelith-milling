/**
 * The retail track's setup writes (SU-Retail-2/3/4/5).
 *
 * One pure-as-possible function per step, each taking `(companyId,
 * payload)` and writing only its own step's records. The read model
 * (`lib/setup/tracks.ts`) ticks each step from what these leave behind:
 * a priced product, a paired till, a cashier's PIN, a test sale.
 *
 * **A test sale says it is a test** (rule 06, SU-Retail-4): `ringTestSale`
 * writes a `RetailSale` with `isTest` and nothing else — no journal, no
 * posting run, no fiscal device. It must never grow a second job.
 */

import { createHash, randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";

import { money, quantity } from "@/lib/money";
import { prisma } from "@/lib/prisma";
import { issueTillPin } from "@/lib/retail/people/pins";
import { findDefaultPriceList } from "@/lib/retail/prices/change";
import { normalizeBarcode, normalizeSku } from "@/lib/retail/products/input";
import { TILL_PIN_LENGTH } from "@/lib/retail/till-pin";

type Tx = Prisma.TransactionClient;

/* ---------------------------------------------------------------------- *
 * Shared reads: the shop's site, its default list, a free code
 * ---------------------------------------------------------------------- */

/** The shop's site: the one asked for, the profile's default, its first, or a new "Main". */
async function shopSite(
  tx: Tx,
  companyId: string,
  siteId?: string | null,
): Promise<{ id: string; name: string }> {
  if (siteId) {
    const asked = await tx.site.findFirst({ where: { id: siteId, companyId }, select: { id: true, name: true } });
    if (asked) return asked;
  }
  const profile = await tx.retailShopProfile.findUnique({
    where: { companyId },
    select: { defaultSiteId: true },
  });
  if (profile?.defaultSiteId) {
    const site = await tx.site.findUnique({ where: { id: profile.defaultSiteId }, select: { id: true, name: true } });
    if (site) return site;
  }
  const first = await tx.site.findFirst({
    where: { companyId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  if (first) return first;
  return tx.site.create({ data: { companyId, name: "Main", code: "MAIN" }, select: { id: true, name: true } });
}

/** The default list every new product's price goes on (SU-Retail-2), made if there is none. */
async function ensureDefaultPriceList(tx: Tx, companyId: string) {
  const list = await findDefaultPriceList(tx, companyId);
  if (list) return list;
  return tx.priceList.create({
    data: {
      companyId,
      name: "Retail",
      kind: "RETAIL",
      isDefault: true,
      currency: "USD",
      // A Zimbabwean shelf price is what the customer pays: VAT is inside it.
      taxInclusive: true,
      state: "ON",
      audience: "EVERYONE",
      whenKind: "ALWAYS",
    },
    select: { id: true, name: true, currency: true, taxInclusive: true, isDefault: true },
  });
}

/** The unit a typed "each" or "kg" means on the product row. */
function unitOf(typed: string | null | undefined): "EACH" | "KILOGRAM" | "LITRE" | "METRE" | "PACKAGE" {
  const unit = typed?.trim().toLowerCase();
  if (unit === "kg" || unit === "kilogram") return "KILOGRAM";
  if (unit === "l" || unit === "litre" || unit === "liter") return "LITRE";
  if (unit === "m" || unit === "metre" || unit === "meter") return "METRE";
  if (unit === "pack" || unit === "package") return "PACKAGE";
  return "EACH";
}

/** A code no product of the company has, nor any stock line at the site: the name's, then -2, -3… */
async function freeCode(tx: Tx, companyId: string, siteId: string, name: string): Promise<string> {
  const base = normalizeSku(name) || "PRODUCT";
  for (let n = 1; ; n += 1) {
    const code = n === 1 ? base : `${base}-${n}`;
    const [taken, lined] = await Promise.all([
      tx.product.findFirst({ where: { companyId, code }, select: { id: true } }),
      tx.inventoryItem.findFirst({ where: { siteId, itemCode: code }, select: { id: true } }),
    ]);
    if (!taken && !lined) return code;
  }
}

/* ---------------------------------------------------------------------- *
 * 3 · Products and prices (SU-Retail-2)
 * ---------------------------------------------------------------------- */

/** One row of the starter catalogue or an import: name, and a price if it has one. */
export type StarterItem = {
  name: string;
  barcode?: string | null;
  unit?: string | null;
  price?: number | string | null;
};

/**
 * Add the starter catalogue (SU-Retail-2): a default price list if the shop
 * has none, then a product — and a price on that list — for every item.
 *
 * A row without a price is **listed and skipped** (the board's own blocked-by
 * words): the product exists, the price waits, and the step stays blocked
 * until one item has one. Calling twice with the same rows keeps the first
 * set — a product that already exists is not made again.
 */
export async function writeStarterProducts(
  companyId: string,
  payload: { items: StarterItem[]; replace?: boolean },
): Promise<{ created: number; priced: number }> {
  return prisma.$transaction(async (tx) => {
    const list = await ensureDefaultPriceList(tx, companyId);

    // "Replace file" (the import board): the rows already on the catalogue
    // step aside for the ones about to be written.
    if (payload.replace) {
      const now = new Date();
      await tx.product.updateMany({
        where: { companyId, archivedAt: null },
        data: { archivedAt: now, isActive: false },
      });
    }

    let created = 0;
    let priced = 0;
    for (const item of payload.items) {
      const name = item.name.trim();
      if (!name) continue;
      // Idempotent-ish: a product the shop already has keeps its row.
      const existing = await tx.product.findFirst({
        where: { companyId, name: { equals: name, mode: "insensitive" }, archivedAt: null },
        select: { id: true },
      });
      if (existing) continue;

      const site = await shopSite(tx, companyId);
      const code = await freeCode(tx, companyId, site.id, name);
      const price = item.price == null || item.price === "" ? null : money(item.price);
      const product = await tx.product.create({
        data: {
          companyId,
          code,
          name,
          kind: "GOODS",
          unit: unitOf(item.unit),
          standardPrice: price ?? new Prisma.Decimal(0),
          barcode: normalizeBarcode(String(item.barcode ?? "")),
          isActive: true,
        },
        select: { id: true },
      });

      // The product's stock line, where a sale's lines point at it.
      const place =
        (await tx.stockLocation.findFirst({
          where: { siteId: site.id, isActive: true },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        })) ??
        (await tx.stockLocation.create({
          data: { siteId: site.id, code: "SHOP-FLOOR", name: "Shop floor" },
          select: { id: true },
        }));
      await tx.inventoryItem.create({
        data: {
          itemCode: code,
          name,
          category: "RETAIL",
          unit: "each",
          siteId: site.id,
          locationId: place.id,
          productId: product.id,
        },
        select: { id: true },
      });

      if (price) {
        await tx.productPrice.create({
          data: {
            companyId,
            priceListId: list.id,
            productId: product.id,
            minQuantity: new Prisma.Decimal(1),
            unitPrice: price,
          },
          select: { id: true },
        });
        priced += 1;
      }
      created += 1;
    }
    return { created, priced };
  });
}

/* ---------------------------------------------------------------------- *
 * 4 · Tills and payments (SU-Retail-3)
 * ---------------------------------------------------------------------- */

export type TillMethods = {
  cashUsd?: boolean;
  cashZig?: boolean;
  card?: boolean;
  ecocash?: boolean;
  ecocashMerchantCode?: string | null;
};

/**
 * Set up the till (SU-Retail-3): a register, paired to this browser, with
 * the payment methods the owner said the shop takes.
 *
 * **A till is paired** is the step's done-when, so pairing is part of the
 * write: a `RetailDevice` joined to the register and never unpaired. The
 * **fiscal device can wait for Home** (the board's own words): nothing here
 * connects one, and the EcoCash merchant number is stored but never charged.
 */
export async function writeTill(
  companyId: string,
  payload: { name: string; siteId?: string | null; pairedById?: string | null; methods?: TillMethods },
): Promise<{ registerId: string; name: string }> {
  return prisma.$transaction(async (tx) => {
    const name = payload.name.trim() || "Till 1";
    const site = await shopSite(tx, companyId, payload.siteId);
    const pairedById =
      payload.pairedById ??
      (await tx.user.findFirst({
        where: { companyId },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      }))?.id;
    if (!pairedById) throw new Error("A till pairs to a person, and this workspace has none.");

    const code = await (async () => {
      for (let n = 1; ; n += 1) {
        const candidate = `TILL-${n}`;
        const taken = await tx.retailRegister.findFirst({ where: { companyId, code: candidate }, select: { id: true } });
        if (!taken) return candidate;
      }
    })();

    const register = await tx.retailRegister.create({
      data: { companyId, code, name, siteId: site.id, deviceKind: "BROWSER" },
      select: { id: true, name: true },
    });

    // Paired: sha256 of a random device key (the key itself is never kept).
    await tx.retailDevice.create({
      data: {
        companyId,
        registerId: register.id,
        kind: "BROWSER",
        label: name,
        keyHash: createHash("sha256").update(randomUUID()).digest("hex"),
        pairedById,
      },
      select: { id: true },
    });

    const methods = payload.methods ?? {};
    await tx.retailPaymentSettings.upsert({
      where: { companyId },
      update: {
        takeCashUsd: methods.cashUsd ?? undefined,
        takeCashZig: methods.cashZig ?? undefined,
        takeCard: methods.card ?? undefined,
        takeEcocash: methods.ecocash ?? undefined,
        ecocashMerchantCode: methods.ecocashMerchantCode?.trim() || undefined,
      },
      create: {
        companyId,
        takeCashUsd: methods.cashUsd ?? true,
        takeCashZig: methods.cashZig ?? true,
        takeCard: methods.card ?? false,
        takeEcocash: methods.ecocash ?? true,
        ecocashMerchantCode: methods.ecocashMerchantCode?.trim() || null,
      },
      select: { companyId: true },
    });

    return { registerId: register.id, name: register.name };
  });
}

/* ---------------------------------------------------------------------- *
 * 5 · Staff and PINs (SU-Retail-4)
 * ---------------------------------------------------------------------- */

/**
 * Add a person and give them a till PIN (SU-Retail-4): a user in the shop's
 * own role, and the four digits hashed the same way the till checks them
 * (`issueTillPin`: bcrypt, cost 10, must be changed on first use). A
 * **cashier has a PIN** is the step's done-when.
 */
export async function writeStaffPin(
  companyId: string,
  payload: {
    person: { name: string; email?: string | null; role?: string | null };
    pin: string;
    issuedById?: string | null;
  },
): Promise<{ userId: string }> {
  return prisma.$transaction(async (tx) => {
    const name = payload.person.name.trim();
    if (!name) throw new Error("A person needs a name.");
    if (!new RegExp(`^\\d{${TILL_PIN_LENGTH}}$`).test(payload.pin)) {
      throw new Error(`A PIN is exactly ${TILL_PIN_LENGTH} digits.`);
    }

    const user = await tx.user.create({
      data: {
        // Null for someone who only uses a till: they never sign in to the admin.
        email: payload.person.email?.trim() || null,
        name,
        role: payload.person.role === "MANAGER" ? "MANAGER" : "CLERK",
        companyId,
      },
      select: { id: true },
    });

    const issuedById =
      payload.issuedById ??
      (
        await tx.user.findFirst({
          where: { companyId, role: { in: ["SUPERADMIN", "MANAGER"] } },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        })
      )?.id ??
      user.id;

    // The existing till code's own hashing: bcrypt, and the digits never stored.
    await issueTillPin(tx, { companyId, userId: user.id, issuedById, typed: payload.pin });
    return { userId: user.id };
  });
}

/* ---------------------------------------------------------------------- *
 * 6 · A test sale (SU-Retail-4/5, rule 06)
 * ---------------------------------------------------------------------- */

/** What one line of a test sale rings: a product, and how many of it. */
export type TestSaleLine = { productId: string; quantity: number | string };

/**
 * Ring one test sale (SU-Retail-4/5): a `RetailSale` marked `isTest`, its
 * lines, and nothing else.
 *
 * Rule 06: **a test sale says it is a test, prints as one and never reaches
 * the books or the fiscal device.** That is why this is a direct write and
 * not the POS path — the POS posts to the journal and fiscalises; this
 * sale must do neither, so it does not go near them. Totals are read from
 * the prices the products step wrote, on the default list.
 */
export async function ringTestSale(
  companyId: string,
  payload: { lines: TestSaleLine[]; cashGiven?: number | string | null },
): Promise<{ saleId: string; saleNo: string; total: Prisma.Decimal; change: Prisma.Decimal }> {
  return prisma.$transaction(async (tx) => {
    const wanted = payload.lines
      .map((line) => ({ productId: line.productId, quantity: quantity(line.quantity) }))
      .filter((line) => line.quantity.greaterThan(0));
    if (wanted.length === 0) throw new Error("A test sale needs at least one product.");

    const products = await tx.product.findMany({
      where: { companyId, id: { in: wanted.map((line) => line.productId) } },
    });
    const byId = new Map(products.map((product) => [product.id, product]));
    for (const line of wanted) {
      if (!byId.get(line.productId)) throw new Error("One of the lines is not one of this shop's products.");
    }

    // Totals from the price list (SU-Retail-2's own writes): the default
    // list first, any list at all second, the product's fallback price last.
    const list = await findDefaultPriceList(tx, companyId);
    const priced = new Map<string, Prisma.Decimal>();
    for (const line of wanted) {
      const product = byId.get(line.productId)!;
      let unitPrice: Prisma.Decimal | null = null;
      if (list) {
        const rows = await tx.productPrice.findMany({
          where: { companyId, priceListId: list.id, productId: product.id },
          orderBy: { minQuantity: "desc" },
        });
        unitPrice = rows.find((row) => row.minQuantity.lessThanOrEqualTo(line.quantity))?.unitPrice ?? null;
      }
      if (!unitPrice) {
        unitPrice =
          (await tx.productPrice.findFirst({ where: { companyId, productId: product.id }, orderBy: { unitPrice: "desc" } }))
            ?.unitPrice ?? null;
      }
      if (!unitPrice) {
        unitPrice = product.standardPrice.greaterThan(0) ? product.standardPrice : null;
      }
      if (!unitPrice) throw new Error(`${product.name} has no price to ring.`);
      priced.set(product.id, unitPrice);
    }

    // The till it is rung on: the paired device's register, else the shop's site.
    const device = await tx.retailDevice.findFirst({
      where: { companyId, unpairedAt: null },
      orderBy: { pairedAt: "asc" },
      select: { id: true, registerId: true },
    });
    const site = device
      ? await tx.retailRegister.findUnique({ where: { id: device.registerId }, select: { siteId: true } })
      : null;
    const shop = await shopSite(tx, companyId, site?.siteId ?? null);

    let total = new Prisma.Decimal(0);
    const lineRows = wanted.map((line) => {
      const product = byId.get(line.productId)!;
      const unitPrice = priced.get(product.id)!;
      const lineTotal = unitPrice.times(line.quantity);
      total = total.plus(lineTotal);
      return { product, line, unitPrice, lineTotal };
    });
    total = money(total);
    const cash = payload.cashGiven == null || payload.cashGiven === "" ? null : money(payload.cashGiven);
    const change = cash && cash.greaterThan(total) ? cash.minus(total) : new Prisma.Decimal(0);

    // Stock lines to point at: the product's own, made where it is kept if
    // it has none (the products step makes one; an older product may not).
    const lineWrites: Array<{
      companyId: string;
      inventoryItemId: string;
      productId: string;
      itemName: string;
      quantity: Prisma.Decimal;
      unitPrice: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
      costUnit: Prisma.Decimal;
      costTotal: Prisma.Decimal;
      depositAmount: Prisma.Decimal;
    }> = [];
    for (const row of lineRows) {
      const item =
        (await tx.inventoryItem.findFirst({
          where: { productId: row.product.id, siteId: shop.id },
          select: { id: true },
        })) ??
        (await tx.inventoryItem.findFirst({ where: { productId: row.product.id }, select: { id: true } }));
      let inventoryItemId = item?.id;
      if (!inventoryItemId) {
        const place =
          (await tx.stockLocation.findFirst({
            where: { siteId: shop.id, isActive: true },
            orderBy: { createdAt: "asc" },
            select: { id: true },
          })) ??
          (await tx.stockLocation.create({
            data: { siteId: shop.id, code: "SHOP-FLOOR", name: "Shop floor" },
            select: { id: true },
          }));
        inventoryItemId = (
          await tx.inventoryItem.create({
            data: {
              itemCode: row.product.code,
              name: row.product.name,
              category: "RETAIL",
              unit: "each",
              siteId: shop.id,
              locationId: place.id,
              productId: row.product.id,
            },
            select: { id: true },
          })
        ).id;
      }
      lineWrites.push({
        companyId,
        inventoryItemId,
        productId: row.product.id,
        itemName: row.product.name,
        quantity: row.line.quantity,
        unitPrice: row.unitPrice,
        taxAmount: new Prisma.Decimal(0),
        lineTotal: row.lineTotal,
        costUnit: new Prisma.Decimal(0),
        costTotal: new Prisma.Decimal(0),
        depositAmount: new Prisma.Decimal(0),
      });
    }

    // The sale itself: `isTest`, "SALE", no journal, no fiscal number (rule 06).
    const saleNo = `TEST-${randomUUID()}`;
    const sale = await tx.retailSale.create({
      data: {
        companyId,
        saleNo,
        siteId: shop.id,
        registerId: device?.registerId ?? null,
        deviceId: device?.id ?? null,
        saleType: "SALE",
        isTest: true,
        subtotal: total,
        taxAmount: new Prisma.Decimal(0),
        totalAmount: total,
        baseAmount: total,
        currency: "USD",
        exchangeRate: new Prisma.Decimal(1),
        tenderedAmount: cash,
        changeAmount: change,
        lines: { create: lineWrites },
      },
      select: { id: true, saleNo: true, totalAmount: true, changeAmount: true },
    });

    return { saleId: sale.id, saleNo: sale.saleNo, total: sale.totalAmount, change: sale.changeAmount ?? new Prisma.Decimal(0) };
  });
}