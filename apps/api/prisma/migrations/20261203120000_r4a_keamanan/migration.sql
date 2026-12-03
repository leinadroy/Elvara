-- R4a Keamanan kampus (ADR 0009)
-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('SCHEDULED', 'INSIDE', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "ExitPermitStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'RELEASED', 'NEEDS_REVIEW', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ExitReason" AS ENUM ('SICK', 'FAMILY', 'APPOINTMENT', 'OTHER');

-- AlterEnum
ALTER TYPE "RoleKey" ADD VALUE 'SECURITY';

-- AlterTable
ALTER TABLE "student_guardian" ADD COLUMN     "canPickUp" BOOLEAN NOT NULL DEFAULT false;

-- ADR 0009: tautan Ayah/Ibu yang sudah ada diberi hak jemput.
UPDATE "student_guardian" SET "canPickUp" = true WHERE "relationship" IN ('FATHER', 'MOTHER') AND "status" <> 'REVOKED';

-- CreateTable
CREATE TABLE "security_post" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visitor" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "organization" TEXT,
    "phone" TEXT,
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visitor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "visitorId" UUID NOT NULL,
    "hostEmployeeId" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "buildingId" UUID NOT NULL,
    "roomId" UUID,
    "plannedStart" TIMESTAMP(3) NOT NULL,
    "plannedEnd" TIMESTAMP(3),
    "status" "VisitStatus" NOT NULL DEFAULT 'SCHEDULED',
    "badgeNo" TEXT,
    "idChecked" BOOLEAN NOT NULL DEFAULT false,
    "checkInAt" TIMESTAMP(3),
    "checkInById" UUID,
    "checkInPostId" UUID,
    "checkOutAt" TIMESTAMP(3),
    "checkOutById" UUID,
    "checkOutPostId" UUID,
    "overdueNotifiedAt" TIMESTAMP(3),
    "arrivalNotifiedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_exit_permit" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "permitDate" DATE NOT NULL,
    "plannedTime" TEXT NOT NULL,
    "reasonCategory" "ExitReason" NOT NULL,
    "reasonNote" TEXT,
    "requestedById" UUID NOT NULL,
    "pickupGuardianId" UUID,
    "pickupName" TEXT,
    "pickupRelation" TEXT,
    "exitPostId" UUID,
    "status" "ExitPermitStatus" NOT NULL DEFAULT 'SUBMITTED',
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "reviewNote" TEXT,
    "cancelReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_exit_permit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_release_event" (
    "id" UUID NOT NULL,
    "permitId" UUID NOT NULL,
    "guardUserId" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "pickupDescription" TEXT NOT NULL,
    "releasedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_release_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "security_post_roomId_key" ON "security_post"("roomId");

-- CreateIndex
CREATE INDEX "security_post_schoolId_idx" ON "security_post"("schoolId");

-- CreateIndex
CREATE INDEX "visitor_schoolId_fullName_idx" ON "visitor"("schoolId", "fullName");

-- CreateIndex
CREATE INDEX "visit_schoolId_status_plannedStart_idx" ON "visit"("schoolId", "status", "plannedStart");

-- CreateIndex
CREATE INDEX "visit_schoolId_buildingId_plannedStart_idx" ON "visit"("schoolId", "buildingId", "plannedStart");

-- CreateIndex
CREATE INDEX "visit_hostEmployeeId_plannedStart_idx" ON "visit"("hostEmployeeId", "plannedStart");

-- CreateIndex
CREATE INDEX "visit_visitorId_idx" ON "visit"("visitorId");

-- CreateIndex
CREATE INDEX "student_exit_permit_schoolId_permitDate_status_idx" ON "student_exit_permit"("schoolId", "permitDate", "status");

-- CreateIndex
CREATE INDEX "student_exit_permit_studentId_permitDate_idx" ON "student_exit_permit"("studentId", "permitDate");

-- CreateIndex
CREATE UNIQUE INDEX "student_release_event_permitId_key" ON "student_release_event"("permitId");

-- CreateIndex
CREATE INDEX "student_release_event_postId_releasedAt_idx" ON "student_release_event"("postId", "releasedAt");

-- AddForeignKey
ALTER TABLE "security_post" ADD CONSTRAINT "security_post_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "visitor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_hostEmployeeId_fkey" FOREIGN KEY ("hostEmployeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_checkInPostId_fkey" FOREIGN KEY ("checkInPostId") REFERENCES "security_post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_checkOutPostId_fkey" FOREIGN KEY ("checkOutPostId") REFERENCES "security_post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_exit_permit" ADD CONSTRAINT "student_exit_permit_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_exit_permit" ADD CONSTRAINT "student_exit_permit_pickupGuardianId_fkey" FOREIGN KEY ("pickupGuardianId") REFERENCES "guardian"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_exit_permit" ADD CONSTRAINT "student_exit_permit_exitPostId_fkey" FOREIGN KEY ("exitPostId") REFERENCES "security_post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_release_event" ADD CONSTRAINT "student_release_event_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "student_exit_permit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_release_event" ADD CONSTRAINT "student_release_event_postId_fkey" FOREIGN KEY ("postId") REFERENCES "security_post"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

