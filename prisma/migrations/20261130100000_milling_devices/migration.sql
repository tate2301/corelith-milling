-- The browsers each person has used the mill from, by FingerprintJS visitor
-- id, so the audit log can name a device and flag one new to that person.

CREATE TABLE "MillingDevice" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "visitorId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "lastIp" TEXT,
  "firstSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MillingDevice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MillingDevice_seen_check" CHECK ("lastSeen" >= "firstSeen")
);
CREATE UNIQUE INDEX "MillingDevice_companyId_userId_visitorId_key" ON "MillingDevice"("companyId", "userId", "visitorId");
CREATE INDEX "MillingDevice_companyId_visitorId_idx" ON "MillingDevice"("companyId", "visitorId");
