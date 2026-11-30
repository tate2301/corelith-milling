/**
 * The device on the mill's audit events (Grandmeal spec, Audit trail): each
 * mill call says which browser it came from, `millRoute` keeps that with the
 * address for the request, and every event the request writes carries it.
 * The audit log names the device, flags one new to its person and filters by
 * it. A call without the header still works, its device unknown by id.
 */
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/prisma";

import { makeMill, removeMill } from "../testing/fixture";
import { auditLog, detailsOf } from "./log";
import { currentDevice, deviceFromHeaders, runWithDevice } from "./device";
import { deviceLabel } from "./device-label";
import { writeMillAuditEvent } from "./write";

const auth = vi.hoisted(() => ({ companyId: "", userId: "" }));
vi.mock("@/lib/api-utils", async () => ({
  ...(await import("@/lib/api-response")),
  validateSession: async () => ({ session: { user: { id: auth.userId, companyId: auth.companyId, role: "SUPERADMIN", workspaceProfile: "GENERAL", enabledFeatures: ["milling.home"] } } }),
}));
import { POST as setTreatment } from "@/app/api/milling/cost-treatments/route";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A146P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 Edg/129.0.0.0";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const VISITOR = "3f9a1c0b7e2d4a5b8c6d9e0f1a2b3c4d";

let mill: Awaited<ReturnType<typeof makeMill>>;
beforeAll(async () => {
  mill = await makeMill("audit-device");
  auth.companyId = mill.companyId;
  auth.userId = mill.userId;
});
afterAll(async () => {
  if (mill) await removeMill(mill.companyId);
});

describe("the device's label", () => {
  it("names the browser, the system and the kind of device", () => {
    expect(deviceLabel(ANDROID)).toBe("Chrome on Android phone");
    expect(deviceLabel(WINDOWS)).toBe("Edge on Windows desktop");
    expect(deviceLabel(IPHONE)).toBe("Safari on iOS phone");
    expect(deviceLabel("")).toBe("Unknown device");
  });
});

describe("the request's device", () => {
  it("reads the visitor id, the label and the trusted address", () => {
    const device = deviceFromHeaders(new Headers({ "x-mill-device": VISITOR, "x-mill-device-label": "Chrome on Android phone", "x-forwarded-for": "6.6.6.6, 41.60.1.2", "user-agent": WINDOWS }));
    expect(device).toEqual({ id: VISITOR, label: "Chrome on Android phone", ip: "41.60.1.2" });
  });

  it("without the header, is unknown by id and named from the user agent", () => {
    expect(deviceFromHeaders(new Headers({ "user-agent": IPHONE }))).toEqual({ id: null, label: "Safari on iOS phone", ip: null });
    // Something that is not a visitor id, or a label with markup, is not taken.
    expect(deviceFromHeaders(new Headers({ "x-mill-device": "<script>", "x-mill-device-label": "<b>x</b>", "user-agent": ANDROID }))).toMatchObject({ id: null, label: "Chrome on Android phone" });
  });

  it("is added to the payload of every event written inside it, and only there", async () => {
    const base = { companyId: mill.companyId, actorId: mill.userId, eventType: "milling.test.device", payload: { litres: 4 } };
    await runWithDevice({ id: VISITOR, label: "Chrome on Android phone", ip: "41.60.1.2" }, async () => {
      expect(currentDevice()?.id).toBe(VISITOR);
      await writeMillAuditEvent({ ...base, entityId: "inside" });
    });
    expect(currentDevice()).toBeUndefined();
    await writeMillAuditEvent({ ...base, entityId: "outside" });
    const events = await prisma.platformAuditEvent.findMany({ where: { companyId: mill.companyId, eventType: "milling.test.device" } });
    const payload = (entityId: string) => JSON.parse(events.find((event) => event.entityId === entityId)!.payloadJson!);
    expect(payload("inside")).toEqual({ litres: 4, device: { id: VISITOR, label: "Chrome on Android phone", ip: "41.60.1.2" } });
    expect(payload("outside")).toEqual({ litres: 4 });
    // The details line stays the event's own figures.
    expect(detailsOf(events.find((event) => event.entityId === "inside")!.payloadJson, null)).toBe("litres 4");
  });
});

describe("a mill call and the audit log", () => {
  const call = (headers: Record<string, string>) =>
    setTreatment(
      new NextRequest("http://localhost/api/milling/cost-treatments", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ ids: [mill.product("DIESEL")], treatment: "OPERATING_EXPENSE" }) }),
      { params: Promise.resolve({}) },
    );

  it("records the device with the change, notes it against the person, and shows it", async () => {
    const response = await call({ "x-mill-device": VISITOR, "x-mill-device-label": "Chrome on Android phone", "x-forwarded-for": "41.60.1.2", "user-agent": ANDROID });
    expect(response.status).toBe(201);
    const sighting = await prisma.millingDevice.findUniqueOrThrow({ where: { companyId_userId_visitorId: { companyId: mill.companyId, userId: mill.userId, visitorId: VISITOR } } });
    expect([sighting.label, sighting.lastIp]).toEqual(["Chrome on Android phone", "41.60.1.2"]);

    const row = (await auditLog(prisma, mill.companyId)).find((entry) => entry.eventType === "milling.cost-treatment.set");
    expect(row).toMatchObject({ device: "Chrome on Android phone · 3f9a1c", deviceId: VISITOR, deviceNew: "New device", ip: "41.60.1.2" });
    expect(row?.details).toContain("to OPERATING_EXPENSE");
  });

  it("still works without the header: the device is unknown by id", async () => {
    await prisma.platformAuditEvent.deleteMany({ where: { companyId: mill.companyId, eventType: "milling.cost-treatment.set" } });
    const response = await call({ "user-agent": WINDOWS });
    expect(response.status).toBe(201);
    const row = (await auditLog(prisma, mill.companyId)).find((entry) => entry.eventType === "milling.cost-treatment.set");
    expect(row).toMatchObject({ device: "Edge on Windows desktop", deviceId: null, deviceNew: null });
    expect(await prisma.millingDevice.count({ where: { companyId: mill.companyId } })).toBe(1);
    // An event written with no request at all is an unknown device.
    expect((await auditLog(prisma, mill.companyId)).find((entry) => entry.eventType === "milling.test.device" && entry.device === "Unknown device")).toBeDefined();
  });

  it("flags a device only while it is new to the person", async () => {
    await prisma.millingDevice.updateMany({ where: { companyId: mill.companyId }, data: { firstSeen: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } });
    await call({ "x-mill-device": VISITOR, "user-agent": ANDROID });
    const rows = (await auditLog(prisma, mill.companyId)).filter((entry) => entry.deviceId === VISITOR);
    expect(rows.every((entry) => entry.deviceNew === null)).toBe(true);
  });
});
