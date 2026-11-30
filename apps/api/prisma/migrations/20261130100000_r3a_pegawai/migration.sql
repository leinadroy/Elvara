-- CreateEnum
CREATE TYPE "StaffAttendanceEventKind" AS ENUM ('CHECK_IN', 'CHECK_OUT');

-- CreateEnum
CREATE TYPE "StaffAttendanceSource" AS ENUM ('WEB', 'ADMIN');

-- CreateEnum
CREATE TYPE "StaffAttendanceStatus" AS ENUM ('PENDING', 'PRESENT', 'LATE', 'LEAVE', 'ABSENT');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');



-- AlterTable
ALTER TABLE "work_shift" ADD COLUMN     "scheduleId" UUID;

-- CreateTable
CREATE TABLE "work_schedule" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "weekdays" INTEGER[],
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "roomId" UUID,
    "validFrom" DATE NOT NULL,
    "validTo" DATE,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_attendance_event" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "kind" "StaffAttendanceEventKind" NOT NULL,
    "eventAt" TIMESTAMP(3) NOT NULL,
    "source" "StaffAttendanceSource" NOT NULL DEFAULT 'WEB',
    "idempotencyKey" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_attendance_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_attendance_record" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "workDate" DATE NOT NULL,
    "status" "StaffAttendanceStatus" NOT NULL DEFAULT 'PENDING',
    "checkInAt" TIMESTAMP(3),
    "checkOutAt" TIMESTAMP(3),
    "expectedStartAt" TIMESTAMP(3),
    "lateMinutes" INTEGER NOT NULL DEFAULT 0,
    "leaveRequestId" UUID,
    "corrected" BOOLEAN NOT NULL DEFAULT false,
    "finalizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_attendance_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_attendance_correction" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "workDate" DATE NOT NULL,
    "proposedCheckIn" TIMESTAMP(3),
    "proposedCheckOut" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "oldStatus" "StaffAttendanceStatus",
    "oldCheckIn" TIMESTAMP(3),
    "oldCheckOut" TIMESTAMP(3),
    "newStatus" "StaffAttendanceStatus",
    "requestedById" UUID NOT NULL,
    "decision" "CorrectionDecision" NOT NULL DEFAULT 'PENDING',
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_attendance_correction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_type" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "annualQuotaDays" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_request" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "leaveTypeId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "work_schedule_employeeId_validFrom_idx" ON "work_schedule"("employeeId", "validFrom");

-- CreateIndex
CREATE INDEX "work_schedule_schoolId_idx" ON "work_schedule"("schoolId");

-- CreateIndex
CREATE INDEX "staff_attendance_event_employeeId_eventAt_idx" ON "staff_attendance_event"("employeeId", "eventAt");

-- CreateIndex
CREATE UNIQUE INDEX "staff_attendance_event_employeeId_idempotencyKey_key" ON "staff_attendance_event"("employeeId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "staff_attendance_record_schoolId_workDate_idx" ON "staff_attendance_record"("schoolId", "workDate");

-- CreateIndex
CREATE UNIQUE INDEX "staff_attendance_record_employeeId_workDate_key" ON "staff_attendance_record"("employeeId", "workDate");

-- CreateIndex
CREATE INDEX "staff_attendance_correction_schoolId_decision_idx" ON "staff_attendance_correction"("schoolId", "decision");

-- CreateIndex
CREATE INDEX "staff_attendance_correction_employeeId_workDate_idx" ON "staff_attendance_correction"("employeeId", "workDate");

-- CreateIndex
CREATE UNIQUE INDEX "leave_type_schoolId_code_key" ON "leave_type"("schoolId", "code");

-- CreateIndex
CREATE INDEX "leave_request_employeeId_startDate_idx" ON "leave_request"("employeeId", "startDate");

-- CreateIndex
CREATE INDEX "leave_request_schoolId_status_idx" ON "leave_request"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "work_shift_scheduleId_startsAt_key" ON "work_shift"("scheduleId", "startsAt");

-- AddForeignKey
ALTER TABLE "work_shift" ADD CONSTRAINT "work_shift_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "work_schedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_schedule" ADD CONSTRAINT "work_schedule_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_schedule" ADD CONSTRAINT "work_schedule_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance_event" ADD CONSTRAINT "staff_attendance_event_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance_record" ADD CONSTRAINT "staff_attendance_record_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance_correction" ADD CONSTRAINT "staff_attendance_correction_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "leave_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "academic_year"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- R3a: aturan data (ADR 0006)
ALTER TABLE "work_schedule" ADD CONSTRAINT "work_schedule_time_range" CHECK ("endTime" > "startTime");
ALTER TABLE "work_schedule" ADD CONSTRAINT "work_schedule_valid_range" CHECK ("validTo" IS NULL OR "validTo" >= "validFrom");
ALTER TABLE "work_schedule" ADD CONSTRAINT "work_schedule_weekdays" CHECK (cardinality("weekdays") > 0 AND "weekdays" <@ ARRAY[1,2,3,4,5,6,7]);
ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_date_range" CHECK ("endDate" >= "startDate" AND "days" >= 0);
ALTER TABLE "leave_type" ADD CONSTRAINT "leave_type_quota" CHECK ("annualQuotaDays" IS NULL OR "annualQuotaDays" >= 0);
ALTER TABLE "staff_attendance_record" ADD CONSTRAINT "staff_attendance_record_late" CHECK ("lateMinutes" >= 0);
-- Satu koreksi menunggu per pegawai per tanggal.
CREATE UNIQUE INDEX "staff_attendance_correction_one_pending" ON "staff_attendance_correction" ("employeeId", "workDate") WHERE "decision" = 'PENDING';
