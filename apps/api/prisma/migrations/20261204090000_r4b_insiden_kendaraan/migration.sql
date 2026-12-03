-- R4b Insiden keamanan, kendaraan, laporan (ADR 0010)
-- CreateEnum
CREATE TYPE "IncidentCategory" AS ENUM ('THEFT', 'VANDALISM', 'INTRUDER', 'VIOLENCE', 'ACCIDENT', 'FIRE_HAZARD', 'DISORDER', 'OTHER');

-- CreateEnum
CREATE TYPE "IncidentLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'EMERGENCY');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('REPORTED', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'REOPENED');

-- CreateEnum
CREATE TYPE "IncidentPartyKind" AS ENUM ('STUDENT', 'EMPLOYEE', 'VISITOR', 'OTHER');

-- CreateEnum
CREATE TYPE "IncidentPartyRole" AS ENUM ('VICTIM', 'SUSPECT', 'WITNESS', 'INVOLVED');

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('MOTORCYCLE', 'CAR', 'TRUCK', 'OTHER');

-- CreateEnum
CREATE TYPE "VehicleCategory" AS ENUM ('GUEST', 'VENDOR', 'OTHER');

-- CreateEnum
CREATE TYPE "VehicleVisitStatus" AS ENUM ('INSIDE', 'EXITED');



-- CreateTable
CREATE TABLE "security_incident" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "incidentNo" TEXT NOT NULL,
    "category" "IncidentCategory" NOT NULL,
    "level" "IncidentLevel" NOT NULL,
    "status" "IncidentStatus" NOT NULL DEFAULT 'REPORTED',
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "buildingId" UUID,
    "roomId" UUID,
    "locationNote" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "initialAction" TEXT,
    "reportedById" UUID NOT NULL,
    "handlerUserId" UUID,
    "referral" BOOLEAN NOT NULL DEFAULT false,
    "resolutionSummary" TEXT,
    "triageDueAt" TIMESTAMP(3) NOT NULL,
    "triagedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "triageOverdueNotifiedAt" TIMESTAMP(3),
    "maintenanceTicketId" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_incident_event" (
    "id" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" "IncidentStatus",
    "toStatus" "IncidentStatus",
    "note" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_incident_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_incident_party" (
    "id" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "kind" "IncidentPartyKind" NOT NULL,
    "role" "IncidentPartyRole" NOT NULL,
    "studentId" UUID,
    "employeeId" UUID,
    "visitId" UUID,
    "name" TEXT,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_incident_party_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_incident_attachment" (
    "id" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_incident_attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parking_area" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "buildingId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parking_area_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "plate" TEXT NOT NULL,
    "plateNormalized" TEXT NOT NULL,
    "type" "VehicleType" NOT NULL,
    "ownerEmployeeId" UUID,
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_visit" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "visitId" UUID,
    "category" "VehicleCategory" NOT NULL,
    "purpose" TEXT,
    "driverName" TEXT,
    "buildingId" UUID NOT NULL,
    "parkingAreaId" UUID,
    "status" "VehicleVisitStatus" NOT NULL DEFAULT 'INSIDE',
    "entryAt" TIMESTAMP(3) NOT NULL,
    "entryById" UUID NOT NULL,
    "entryPostId" UUID NOT NULL,
    "exitAt" TIMESTAMP(3),
    "exitById" UUID,
    "exitPostId" UUID,
    "notExitedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_visit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "security_incident_maintenanceTicketId_key" ON "security_incident"("maintenanceTicketId");

-- CreateIndex
CREATE INDEX "security_incident_schoolId_status_occurredAt_idx" ON "security_incident"("schoolId", "status", "occurredAt");

-- CreateIndex
CREATE INDEX "security_incident_schoolId_buildingId_status_idx" ON "security_incident"("schoolId", "buildingId", "status");

-- CreateIndex
CREATE INDEX "security_incident_handlerUserId_status_idx" ON "security_incident"("handlerUserId", "status");

-- CreateIndex
CREATE INDEX "security_incident_reportedById_idx" ON "security_incident"("reportedById");

-- CreateIndex
CREATE UNIQUE INDEX "security_incident_schoolId_incidentNo_key" ON "security_incident"("schoolId", "incidentNo");

-- CreateIndex
CREATE INDEX "security_incident_event_incidentId_occurredAt_idx" ON "security_incident_event"("incidentId", "occurredAt");

-- CreateIndex
CREATE INDEX "security_incident_party_incidentId_idx" ON "security_incident_party"("incidentId");

-- CreateIndex
CREATE UNIQUE INDEX "security_incident_attachment_storageKey_key" ON "security_incident_attachment"("storageKey");

-- CreateIndex
CREATE INDEX "security_incident_attachment_incidentId_idx" ON "security_incident_attachment"("incidentId");

-- CreateIndex
CREATE INDEX "parking_area_schoolId_idx" ON "parking_area"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "parking_area_buildingId_name_key" ON "parking_area"("buildingId", "name");

-- CreateIndex
CREATE INDEX "vehicle_ownerEmployeeId_idx" ON "vehicle"("ownerEmployeeId");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_schoolId_plateNormalized_key" ON "vehicle"("schoolId", "plateNormalized");

-- CreateIndex
CREATE INDEX "vehicle_visit_schoolId_status_buildingId_idx" ON "vehicle_visit"("schoolId", "status", "buildingId");

-- CreateIndex
CREATE INDEX "vehicle_visit_schoolId_entryAt_idx" ON "vehicle_visit"("schoolId", "entryAt");

-- CreateIndex
CREATE INDEX "vehicle_visit_vehicleId_entryAt_idx" ON "vehicle_visit"("vehicleId", "entryAt");

-- CreateIndex
CREATE INDEX "vehicle_visit_visitId_idx" ON "vehicle_visit"("visitId");

-- AddForeignKey
ALTER TABLE "security_incident" ADD CONSTRAINT "security_incident_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_incident" ADD CONSTRAINT "security_incident_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_incident" ADD CONSTRAINT "security_incident_maintenanceTicketId_fkey" FOREIGN KEY ("maintenanceTicketId") REFERENCES "maintenance_ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_incident_event" ADD CONSTRAINT "security_incident_event_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "security_incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_incident_party" ADD CONSTRAINT "security_incident_party_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "security_incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_incident_party" ADD CONSTRAINT "security_incident_party_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_incident_party" ADD CONSTRAINT "security_incident_party_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_incident_party" ADD CONSTRAINT "security_incident_party_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_incident_attachment" ADD CONSTRAINT "security_incident_attachment_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "security_incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_area" ADD CONSTRAINT "parking_area_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_ownerEmployeeId_fkey" FOREIGN KEY ("ownerEmployeeId") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_visit" ADD CONSTRAINT "vehicle_visit_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_visit" ADD CONSTRAINT "vehicle_visit_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_visit" ADD CONSTRAINT "vehicle_visit_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_visit" ADD CONSTRAINT "vehicle_visit_parkingAreaId_fkey" FOREIGN KEY ("parkingAreaId") REFERENCES "parking_area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_visit" ADD CONSTRAINT "vehicle_visit_entryPostId_fkey" FOREIGN KEY ("entryPostId") REFERENCES "security_post"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_visit" ADD CONSTRAINT "vehicle_visit_exitPostId_fkey" FOREIGN KEY ("exitPostId") REFERENCES "security_post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

