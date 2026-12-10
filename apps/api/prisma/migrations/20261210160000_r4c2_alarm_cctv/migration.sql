-- CreateEnum
CREATE TYPE "SecuritySignalKind" AS ENUM ('FIRE', 'FORCED_DOOR', 'INTRUDER', 'OTHER');

-- CreateEnum
CREATE TYPE "SecuritySignalSource" AS ENUM ('DEVICE', 'GUARD');

-- CreateEnum
CREATE TYPE "SecuritySignalStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'CLOSED');

-- CreateEnum
CREATE TYPE "SecuritySignalOutcome" AS ENUM ('FALSE_ALARM', 'HANDLED', 'INCIDENT');

-- CreateEnum
CREATE TYPE "CameraStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'BROKEN');

-- CreateEnum
CREATE TYPE "FootageRequestStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'SECURED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AccessDeviceKind" ADD VALUE 'ALARM_PANEL';

-- CreateTable
CREATE TABLE "security_signal" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "kind" "SecuritySignalKind" NOT NULL,
    "buildingId" UUID NOT NULL,
    "accessPointId" UUID,
    "deviceId" UUID,
    "externalEventId" TEXT,
    "source" "SecuritySignalSource" NOT NULL,
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reportedById" UUID,
    "status" "SecuritySignalStatus" NOT NULL DEFAULT 'OPEN',
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" UUID,
    "escalatedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedById" UUID,
    "outcome" "SecuritySignalOutcome",
    "closeNote" TEXT,
    "incidentId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_signal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "camera_reference" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "buildingId" UUID NOT NULL,
    "roomId" UUID,
    "name" TEXT NOT NULL,
    "coverage" TEXT NOT NULL,
    "status" "CameraStatus" NOT NULL DEFAULT 'ACTIVE',
    "operator" TEXT NOT NULL,
    "systemRef" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "camera_reference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "footage_request" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "cameraId" UUID NOT NULL,
    "fromAt" TIMESTAMP(3) NOT NULL,
    "toAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "incidentId" UUID,
    "status" "FootageRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "securedById" UUID,
    "securedAt" TIMESTAMP(3),
    "storageLocation" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "footage_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "security_signal_incidentId_key" ON "security_signal"("incidentId");

-- CreateIndex
CREATE INDEX "security_signal_schoolId_status_receivedAt_idx" ON "security_signal"("schoolId", "status", "receivedAt");

-- CreateIndex
CREATE INDEX "security_signal_schoolId_buildingId_receivedAt_idx" ON "security_signal"("schoolId", "buildingId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "security_signal_deviceId_externalEventId_key" ON "security_signal"("deviceId", "externalEventId");

-- CreateIndex
CREATE INDEX "camera_reference_schoolId_buildingId_idx" ON "camera_reference"("schoolId", "buildingId");

-- CreateIndex
CREATE UNIQUE INDEX "camera_reference_schoolId_name_key" ON "camera_reference"("schoolId", "name");

-- CreateIndex
CREATE INDEX "footage_request_schoolId_status_createdAt_idx" ON "footage_request"("schoolId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "footage_request_cameraId_idx" ON "footage_request"("cameraId");

-- AddForeignKey
ALTER TABLE "security_signal" ADD CONSTRAINT "security_signal_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_signal" ADD CONSTRAINT "security_signal_accessPointId_fkey" FOREIGN KEY ("accessPointId") REFERENCES "access_point"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_signal" ADD CONSTRAINT "security_signal_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "access_device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_signal" ADD CONSTRAINT "security_signal_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "security_incident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_reference" ADD CONSTRAINT "camera_reference_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_reference" ADD CONSTRAINT "camera_reference_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "footage_request" ADD CONSTRAINT "footage_request_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "camera_reference"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "footage_request" ADD CONSTRAINT "footage_request_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "security_incident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

