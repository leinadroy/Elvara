-- CreateEnum
CREATE TYPE "SafetyCategory" AS ENUM ('BULLYING', 'PHYSICAL', 'VERBAL_THREAT', 'HARASSMENT', 'AREA_SAFETY', 'NEED_TALK', 'OTHER', 'UNSURE');

-- CreateEnum
CREATE TYPE "SafetyIdentityMode" AS ENUM ('SHOWN', 'HIDDEN');

-- CreateEnum
CREATE TYPE "SafetyContactMode" AS ENUM ('APP_ONLY', 'CALL_OK');

-- CreateEnum
CREATE TYPE "SafetyReportStatus" AS ENUM ('RECEIVED', 'CASE_OPENED', 'OUT_OF_SCOPE');

-- CreateEnum
CREATE TYPE "SafetyUrgency" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "SafetyCaseStatus" AS ENUM ('ASSIGNED', 'IN_PROGRESS', 'MONITORING', 'CLOSED');

-- CreateEnum
CREATE TYPE "SafetyEventKind" AS ENUM ('FACT', 'OBSERVATION', 'ACTION', 'CONTACT', 'REFERRAL', 'DECISION', 'CORRECTION', 'SYSTEM');

-- CreateEnum
CREATE TYPE "EmergencyKind" AS ENUM ('MEDICAL', 'DANGER', 'OTHER');

-- CreateEnum
CREATE TYPE "EmergencyStatus" AS ENUM ('SENT', 'ACKNOWLEDGED', 'RESPONDING', 'RESOLVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HealthComplaint" AS ENUM ('ILLNESS', 'MINOR_INJURY', 'SERIOUS_INJURY', 'OTHER');

-- CreateEnum
CREATE TYPE "HealthOutcome" AS ENUM ('BACK_TO_CLASS', 'REST', 'SENT_HOME', 'REFERRED');

-- CreateEnum
CREATE TYPE "CounselingTopic" AS ENUM ('PERSONAL', 'LEARNING', 'CAREER', 'SOCIAL', 'FAMILY', 'OTHER');

-- CreateEnum
CREATE TYPE "CounselingRequestStatus" AS ENUM ('REQUESTED', 'SCHEDULED', 'DONE', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CounselingAppointmentStatus" AS ENUM ('SCHEDULED', 'DONE', 'NO_SHOW', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RoleKey" ADD VALUE 'COUNSELOR';
ALTER TYPE "RoleKey" ADD VALUE 'HEALTH';

-- CreateTable
CREATE TABLE "safety_setting" (
    "schoolId" UUID NOT NULL,
    "sosEnabled" BOOLEAN NOT NULL DEFAULT false,
    "helpContacts" TEXT,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_setting_pkey" PRIMARY KEY ("schoolId")
);

-- CreateTable
CREATE TABLE "safety_report" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "reportNo" TEXT NOT NULL,
    "category" "SafetyCategory" NOT NULL,
    "narrative" TEXT NOT NULL,
    "whenText" TEXT,
    "placeText" TEXT,
    "dangerNow" BOOLEAN NOT NULL DEFAULT false,
    "identityMode" "SafetyIdentityMode" NOT NULL,
    "contactMode" "SafetyContactMode" NOT NULL DEFAULT 'APP_ONLY',
    "reporterUserId" UUID NOT NULL,
    "reporterRole" "RoleKey" NOT NULL,
    "studentId" UUID,
    "incidentId" UUID,
    "status" "SafetyReportStatus" NOT NULL DEFAULT 'RECEIVED',
    "urgency" "SafetyUrgency",
    "triageNote" TEXT,
    "outOfScopeReason" TEXT,
    "triagedById" UUID,
    "triagedAt" TIMESTAMP(3),
    "triageDueAt" TIMESTAMP(3) NOT NULL,
    "overdueNotifiedAt" TIMESTAMP(3),
    "infoRequestedAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_report_mention" (
    "reportId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,

    CONSTRAINT "safety_report_mention_pkey" PRIMARY KEY ("reportId","employeeId")
);

-- CreateTable
CREATE TABLE "safety_message" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "fromReporter" BOOLEAN NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "requestsInfo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_attachment" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_case" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "urgency" "SafetyUrgency" NOT NULL,
    "status" "SafetyCaseStatus" NOT NULL DEFAULT 'ASSIGNED',
    "ownerUserId" UUID NOT NULL,
    "closeSummary" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "guardiansNotifiedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_case_member" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "roleLabel" TEXT NOT NULL,
    "addedById" UUID NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endAt" TIMESTAMP(3),
    "endedById" UUID,

    CONSTRAINT "safety_case_member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_case_event" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "kind" "SafetyEventKind" NOT NULL,
    "content" TEXT NOT NULL,
    "correctsId" UUID,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_case_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_case_task" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "assigneeUserId" UUID NOT NULL,
    "dueDate" DATE NOT NULL,
    "doneAt" TIMESTAMP(3),
    "doneById" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_case_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_access_grant" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_access_grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emergency_request" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "requestNo" TEXT NOT NULL,
    "requesterUserId" UUID NOT NULL,
    "kind" "EmergencyKind" NOT NULL,
    "buildingId" UUID,
    "placeText" TEXT,
    "note" TEXT,
    "drill" BOOLEAN NOT NULL DEFAULT false,
    "status" "EmergencyStatus" NOT NULL DEFAULT 'SENT',
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" UUID,
    "respondingAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedById" UUID,
    "outcome" TEXT,
    "cancelRequestedAt" TIMESTAMP(3),
    "escalatedAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emergency_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emergency_event" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emergency_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "health_visit" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "arrivedAt" TIMESTAMP(3) NOT NULL,
    "complaint" "HealthComplaint" NOT NULL,
    "complaintNote" TEXT,
    "actionNote" TEXT,
    "outcome" "HealthOutcome",
    "referralTarget" TEXT,
    "leftAt" TIMESTAMP(3),
    "recordedById" UUID NOT NULL,
    "closedById" UUID,
    "guardianNotifiedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "health_visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counseling_request" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "requesterUserId" UUID NOT NULL,
    "requesterRole" "RoleKey" NOT NULL,
    "topic" "CounselingTopic" NOT NULL,
    "note" TEXT,
    "preferredText" TEXT,
    "status" "CounselingRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "counselorUserId" UUID,
    "declineReason" TEXT,
    "safetyCaseId" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "counseling_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counseling_appointment" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "counselorUserId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "roomId" UUID,
    "status" "CounselingAppointmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "counseling_appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counseling_note" (
    "id" UUID NOT NULL,
    "appointmentId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "authorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "counseling_note_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "safety_report_incidentId_key" ON "safety_report"("incidentId");

-- CreateIndex
CREATE INDEX "safety_report_schoolId_status_createdAt_idx" ON "safety_report"("schoolId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "safety_report_reporterUserId_createdAt_idx" ON "safety_report"("reporterUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "safety_report_schoolId_reportNo_key" ON "safety_report"("schoolId", "reportNo");

-- CreateIndex
CREATE UNIQUE INDEX "safety_report_reporterUserId_idempotencyKey_key" ON "safety_report"("reporterUserId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "safety_report_mention_employeeId_idx" ON "safety_report_mention"("employeeId");

-- CreateIndex
CREATE INDEX "safety_message_reportId_createdAt_idx" ON "safety_message"("reportId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "safety_attachment_storageKey_key" ON "safety_attachment"("storageKey");

-- CreateIndex
CREATE INDEX "safety_attachment_reportId_idx" ON "safety_attachment"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "safety_case_reportId_key" ON "safety_case"("reportId");

-- CreateIndex
CREATE INDEX "safety_case_schoolId_status_idx" ON "safety_case"("schoolId", "status");

-- CreateIndex
CREATE INDEX "safety_case_ownerUserId_status_idx" ON "safety_case"("ownerUserId", "status");

-- CreateIndex
CREATE INDEX "safety_case_member_caseId_idx" ON "safety_case_member"("caseId");

-- CreateIndex
CREATE INDEX "safety_case_member_userId_endAt_idx" ON "safety_case_member"("userId", "endAt");

-- CreateIndex
CREATE INDEX "safety_case_event_caseId_createdAt_idx" ON "safety_case_event"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "safety_case_task_caseId_idx" ON "safety_case_task"("caseId");

-- CreateIndex
CREATE INDEX "safety_case_task_assigneeUserId_doneAt_idx" ON "safety_case_task"("assigneeUserId", "doneAt");

-- CreateIndex
CREATE INDEX "safety_access_grant_caseId_userId_expiresAt_idx" ON "safety_access_grant"("caseId", "userId", "expiresAt");

-- CreateIndex
CREATE INDEX "emergency_request_schoolId_status_createdAt_idx" ON "emergency_request"("schoolId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "emergency_request_schoolId_requestNo_key" ON "emergency_request"("schoolId", "requestNo");

-- CreateIndex
CREATE UNIQUE INDEX "emergency_request_requesterUserId_idempotencyKey_key" ON "emergency_request"("requesterUserId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "emergency_event_requestId_createdAt_idx" ON "emergency_event"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "health_visit_schoolId_arrivedAt_idx" ON "health_visit"("schoolId", "arrivedAt");

-- CreateIndex
CREATE INDEX "health_visit_studentId_arrivedAt_idx" ON "health_visit"("studentId", "arrivedAt");

-- CreateIndex
CREATE INDEX "counseling_request_schoolId_status_createdAt_idx" ON "counseling_request"("schoolId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "counseling_request_studentId_idx" ON "counseling_request"("studentId");

-- CreateIndex
CREATE INDEX "counseling_request_requesterUserId_idx" ON "counseling_request"("requesterUserId");

-- CreateIndex
CREATE INDEX "counseling_appointment_counselorUserId_startsAt_idx" ON "counseling_appointment"("counselorUserId", "startsAt");

-- CreateIndex
CREATE INDEX "counseling_appointment_requestId_idx" ON "counseling_appointment"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "counseling_note_appointmentId_versionNo_key" ON "counseling_note"("appointmentId", "versionNo");

-- AddForeignKey
ALTER TABLE "safety_report" ADD CONSTRAINT "safety_report_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_report_mention" ADD CONSTRAINT "safety_report_mention_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "safety_report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_report_mention" ADD CONSTRAINT "safety_report_mention_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_message" ADD CONSTRAINT "safety_message_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "safety_report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_attachment" ADD CONSTRAINT "safety_attachment_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "safety_report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_case" ADD CONSTRAINT "safety_case_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "safety_report"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_case_member" ADD CONSTRAINT "safety_case_member_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "safety_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_case_event" ADD CONSTRAINT "safety_case_event_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "safety_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_case_task" ADD CONSTRAINT "safety_case_task_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "safety_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_access_grant" ADD CONSTRAINT "safety_access_grant_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "safety_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_request" ADD CONSTRAINT "emergency_request_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_event" ADD CONSTRAINT "emergency_event_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "emergency_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_visit" ADD CONSTRAINT "health_visit_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_request" ADD CONSTRAINT "counseling_request_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_request" ADD CONSTRAINT "counseling_request_safetyCaseId_fkey" FOREIGN KEY ("safetyCaseId") REFERENCES "safety_case"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_appointment" ADD CONSTRAINT "counseling_appointment_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "counseling_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_appointment" ADD CONSTRAINT "counseling_appointment_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_note" ADD CONSTRAINT "counseling_note_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "counseling_appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

