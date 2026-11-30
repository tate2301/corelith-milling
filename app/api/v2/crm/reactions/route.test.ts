/**
 * Reactions on a record's feed, through the real handlers and a real database.
 *
 * Pressing a reaction adds it and pressing it again takes it back; the record's
 * feed reads every reaction on it at once; a record in another workspace is
 * not found; and only the five reactions are taken. Only the session is mocked.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";

const { validateSessionMock } = vi.hoisted(() => ({ validateSessionMock: vi.fn() }));

vi.mock("@/lib/api-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-utils")>();
  return { ...actual, validateSession: validateSessionMock };
});

const { GET, POST } = await import("./route");

const SLUG = "crm-reactions-test";
const OTHER = "crm-reactions-test-other";

let companyId: string;
let otherCompanyId: string;
let userId: string;
let clientId: string;
let otherClientId: string;

async function call(response: Promise<Response>) {
  const settled = await response;
  return { status: settled.status, body: await settled.json() };
}

const toggle = (body: unknown) =>
  call(
    POST(
      new NextRequest("http://crm.test/api/v2/crm/reactions", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      }),
    ),
  );
const list = (recordId: string) =>
  call(GET(new NextRequest(`http://crm.test/api/v2/crm/reactions?entity=COMPANY&recordId=${recordId}`)));

const like = (recordId: string, itemId = "act-1") => ({
  entity: "COMPANY",
  recordId,
  item: { type: "ACTIVITY", id: itemId },
  kind: "LIKE",
});

async function clean() {
  for (const slug of [SLUG, OTHER]) {
    await prisma.crmReaction.deleteMany({ where: { company: { slug } } });
    await prisma.crmClient.deleteMany({ where: { company: { slug } } });
    await prisma.user.deleteMany({ where: { company: { slug } } });
    await prisma.company.deleteMany({ where: { slug } });
  }
}

beforeAll(async () => {
  await clean();
  companyId = (await prisma.company.create({ data: { name: SLUG, slug: SLUG } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: OTHER, slug: OTHER } })).id;
  userId = (
    await prisma.user.create({
      data: { email: `${SLUG}@example.invalid`, name: "Rudo", companyId, role: "SALES_REP" },
    })
  ).id;
  clientId = (await prisma.crmClient.create({ data: { companyId, clientNo: "CRMC-0001", name: "Lux Liqour" } })).id;
  otherClientId = (await prisma.crmClient.create({ data: { companyId: otherCompanyId, clientNo: "CRMC-0001", name: "Elsewhere" } })).id;
  validateSessionMock.mockResolvedValue({ session: { user: { id: userId, companyId, role: "SALES_REP" } } });
});

beforeEach(async () => {
  await prisma.crmReaction.deleteMany({ where: { companyId } });
});

afterAll(clean);

describe("reactions on a record's feed", () => {
  it("adds a reaction, then takes it back on the second press", async () => {
    expect(await toggle(like(clientId))).toMatchObject({ status: 201, body: { reacted: true } });
    const listed = await list(clientId);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([
      { itemType: "ACTIVITY", itemId: "act-1", kind: "LIKE", user: { id: userId, name: "Rudo" } },
    ]);

    expect(await toggle(like(clientId))).toMatchObject({ status: 200, body: { reacted: false } });
    expect((await list(clientId)).body).toEqual([]);
  });

  it("reads every item's reactions on the record at once", async () => {
    await toggle(like(clientId, "act-1"));
    await toggle({ ...like(clientId, "act-2"), kind: "DONE" });
    const listed = await list(clientId);
    expect(listed.body.map((row: { itemId: string; kind: string }) => `${row.itemId}:${row.kind}`)).toEqual([
      "act-1:LIKE",
      "act-2:DONE",
    ]);
  });

  it("does not find a record in another workspace", async () => {
    expect((await toggle(like(otherClientId))).status).toBe(404);
  });

  it("takes only the five reactions", async () => {
    expect((await toggle({ ...like(clientId), kind: "ANGRY" })).status).toBe(400);
  });
});
