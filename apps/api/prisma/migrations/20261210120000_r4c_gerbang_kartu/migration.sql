-- R4c-1 gerbang dan kartu akses (PRD R4c, ADR 0015)
-- CreateEnum
CREATE TYPE "AccessDirection" AS ENUM ('IN', 'OUT', 'BOTH');

-- CreateEnum
CREATE TYPE "AccessDeviceKind" AS ENUM ('CARD_READER', 'GATE_BARRIER', 'OTHER');

-- CreateEnum
CREATE TYPE "CredentialKind" AS ENUM ('QR', 'NFC');

-- CreateEnum
CREATE TYPE "CredentialStatus" AS ENUM ('ACTIVE', 'LOST', 'REVOKED');

-- CreateEnum
CREATE TYPE "AccessEventSource" AS ENUM ('TABLET', 'DEVICE', 'MANUAL');

-- CreateEnum
CREATE TYPE "AccessDecision" AS ENUM ('GRANTED', 'REVOKED', 'EXPIRED', 'UNKNOWN', 'OUT_OF_HOURS', 'CHECK');

-- CreateEnum
CREATE TYPE "AccessSubjectKind" AS ENUM ('STUDENT', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "AccessOutcome" AS ENUM ('ALLOWED', 'DENIED');

-- CreateEnum
CREATE TYPE "AccessAnomalyKind" AS ENUM ('REPEATED_DENIAL', 'REVOKED_USED', 'EXIT_WITHOUT_ENTRY', 'LATE_SYNC', 'CLOCK_SKEW');

-- CreateTable
CREATE TABLE "access_point" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "buildingId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "direction" "AccessDirection" NOT NULL DEFAULT 'BOTH',
    "opensAt" TEXT NOT NULL DEFAULT '05:30',
    "closesAt" TEXT NOT NULL DEFAULT '18:00',
    "postId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "access_point_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_device" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "accessPointId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "AccessDeviceKind" NOT NULL DEFAULT 'CARD_READER',
    "deviceRef" TEXT,
    "secretHash" TEXT NOT NULL,
    "secretRotatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3),
    "clockSkewSec" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "access_device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credential" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "kind" "CredentialKind" NOT NULL DEFAULT 'QR',
    "tokenHash" TEXT NOT NULL,
    "tokenSealed" TEXT NOT NULL,
    "status" "CredentialStatus" NOT NULL DEFAULT 'ACTIVE',
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validTo" TIMESTAMP(3),
    "issuedById" UUID,
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "revokeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_event" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "accessPointId" UUID NOT NULL,
    "buildingId" UUID NOT NULL,
    "deviceId" UUID,
    "externalEventId" TEXT,
    "credentialId" UUID,
    "personId" UUID,
    "subjectKind" "AccessSubjectKind",
    "direction" "AccessDirection" NOT NULL,
    "decision" "AccessDecision" NOT NULL,
    "reason" TEXT,
    "source" "AccessEventSource" NOT NULL,
    "permitId" UUID,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" UUID,
    "anonymizedAt" TIMESTAMP(3),

    CONSTRAINT "access_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_event_decision" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "outcome" "AccessOutcome" NOT NULL,
    "note" TEXT NOT NULL,
    "decidedById" UUID NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_event_decision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_anomaly" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "kind" "AccessAnomalyKind" NOT NULL,
    "accessPointId" UUID,
    "buildingId" UUID,
    "deviceId" UUID,
    "eventId" UUID,
    "detail" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,
    "resolveNote" TEXT,

    CONSTRAINT "access_anomaly_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "access_point_schoolId_buildingId_idx" ON "access_point"("schoolId", "buildingId");

-- CreateIndex
CREATE UNIQUE INDEX "access_point_schoolId_code_key" ON "access_point"("schoolId", "code");

-- CreateIndex
CREATE INDEX "access_device_schoolId_accessPointId_idx" ON "access_device"("schoolId", "accessPointId");

-- CreateIndex
CREATE UNIQUE INDEX "credential_tokenHash_key" ON "credential"("tokenHash");

-- CreateIndex
CREATE INDEX "credential_schoolId_status_idx" ON "credential"("schoolId", "status");

-- CreateIndex
CREATE INDEX "credential_personId_idx" ON "credential"("personId");

-- CreateIndex
CREATE INDEX "access_event_schoolId_occurredAt_idx" ON "access_event"("schoolId", "occurredAt");

-- CreateIndex
CREATE INDEX "access_event_accessPointId_occurredAt_idx" ON "access_event"("accessPointId", "occurredAt");

-- CreateIndex
CREATE INDEX "access_event_personId_occurredAt_idx" ON "access_event"("personId", "occurredAt");

-- CreateIndex
CREATE INDEX "access_event_credentialId_occurredAt_idx" ON "access_event"("credentialId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "access_event_deviceId_externalEventId_key" ON "access_event"("deviceId", "externalEventId");

-- CreateIndex
CREATE UNIQUE INDEX "access_event_decision_eventId_key" ON "access_event_decision"("eventId");

-- CreateIndex
CREATE INDEX "access_anomaly_schoolId_resolvedAt_idx" ON "access_anomaly"("schoolId", "resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "access_anomaly_schoolId_dedupeKey_key" ON "access_anomaly"("schoolId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "access_point" ADD CONSTRAINT "access_point_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_point" ADD CONSTRAINT "access_point_postId_fkey" FOREIGN KEY ("postId") REFERENCES "security_post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_device" ADD CONSTRAINT "access_device_accessPointId_fkey" FOREIGN KEY ("accessPointId") REFERENCES "access_point"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credential" ADD CONSTRAINT "credential_personId_fkey" FOREIGN KEY ("personId") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_event" ADD CONSTRAINT "access_event_accessPointId_fkey" FOREIGN KEY ("accessPointId") REFERENCES "access_point"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_event" ADD CONSTRAINT "access_event_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "access_device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_event" ADD CONSTRAINT "access_event_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "credential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_event" ADD CONSTRAINT "access_event_personId_fkey" FOREIGN KEY ("personId") REFERENCES "person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_event" ADD CONSTRAINT "access_event_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "student_exit_permit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_event_decision" ADD CONSTRAINT "access_event_decision_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "access_event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Satu kartu ACTIVE per orang (ADR 0015).
CREATE UNIQUE INDEX "credential_one_active_per_person" ON "credential" ("personId") WHERE "status" = 'ACTIVE';
