-- CreateEnum
CREATE TYPE "StopProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "menu_item" ADD COLUMN     "photoKey" TEXT,
ADD COLUMN     "photoMime" TEXT;

-- AlterTable
ALTER TABLE "security_incident_party" ADD COLUMN     "guardiansNotice" TEXT,
ADD COLUMN     "guardiansNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "guardiansNotifiedById" UUID;

-- AlterTable
ALTER TABLE "staff_attendance_event" ADD COLUMN     "workDate" DATE;
-- Isi hari kerja dari waktu kejadian di zona waktu sekolah, lalu wajibkan.
UPDATE "staff_attendance_event" e SET "workDate" = ((e."eventAt" AT TIME ZONE 'UTC') AT TIME ZONE s."timezone")::date FROM "school" s WHERE s."id" = e."schoolId";
ALTER TABLE "staff_attendance_event" ALTER COLUMN "workDate" SET NOT NULL;

-- AlterTable
ALTER TABLE "transport_route" ADD COLUMN     "driverEmployeeId" UUID;

-- AlterTable
ALTER TABLE "transport_trip" ADD COLUMN     "driverEmployeeId" UUID;

-- CreateTable
CREATE TABLE "canteen_daily_recap" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "orders" INTEGER NOT NULL,
    "pickedUp" INTEGER NOT NULL,
    "notPickedUp" INTEGER NOT NULL,
    "cancelled" INTEGER NOT NULL,
    "valuePickedUp" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "canteen_daily_recap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_daily_recap" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "routeCode" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "direction" "TransportDirection" NOT NULL,
    "status" "TripStatus" NOT NULL,
    "riders" INTEGER NOT NULL,
    "boarded" INTEGER NOT NULL,
    "alighted" INTEGER NOT NULL,
    "notBoarded" INTEGER NOT NULL,
    "skipped" INTEGER NOT NULL,
    "overdue" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_daily_recap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_notice_mute" (
    "userId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_notice_mute_pkey" PRIMARY KEY ("userId","studentId")
);

-- CreateTable
CREATE TABLE "transport_stop_proposal" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "proposedById" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "landmark" TEXT,
    "note" TEXT,
    "status" "StopProposalStatus" NOT NULL DEFAULT 'PENDING',
    "decisionNote" TEXT,
    "stopId" UUID,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_stop_proposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "canteen_daily_recap_schoolId_date_idx" ON "canteen_daily_recap"("schoolId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "canteen_daily_recap_tenantId_date_key" ON "canteen_daily_recap"("tenantId", "date");

-- CreateIndex
CREATE INDEX "transport_daily_recap_schoolId_date_idx" ON "transport_daily_recap"("schoolId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "transport_daily_recap_routeId_date_direction_key" ON "transport_daily_recap"("routeId", "date", "direction");

-- CreateIndex
CREATE INDEX "transport_stop_proposal_schoolId_status_idx" ON "transport_stop_proposal"("schoolId", "status");

-- CreateIndex
CREATE INDEX "transport_stop_proposal_proposedById_idx" ON "transport_stop_proposal"("proposedById");

-- CreateIndex
CREATE INDEX "staff_attendance_event_employeeId_workDate_idx" ON "staff_attendance_event"("employeeId", "workDate");

-- CreateIndex
CREATE INDEX "transport_trip_driverEmployeeId_date_idx" ON "transport_trip"("driverEmployeeId", "date");

-- AddForeignKey
ALTER TABLE "transport_route" ADD CONSTRAINT "transport_route_driverEmployeeId_fkey" FOREIGN KEY ("driverEmployeeId") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip" ADD CONSTRAINT "transport_trip_driverEmployeeId_fkey" FOREIGN KEY ("driverEmployeeId") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

