-- CreateEnum
CREATE TYPE "BorrowerKind" AS ENUM ('STUDENT', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "CatalogStatus" AS ENUM ('ACTIVE', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "CopyCondition" AS ENUM ('GOOD', 'DAMAGED', 'LOST');

-- CreateEnum
CREATE TYPE "CopyStatus" AS ENUM ('AVAILABLE', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "FineStatus" AS ENUM ('UNPAID', 'PAID', 'WAIVED');

-- CreateEnum
CREATE TYPE "RoomBookingStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AssetCondition" AS ENUM ('GOOD', 'FAIR', 'POOR', 'BROKEN');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('ACTIVE', 'IN_REPAIR', 'DISPOSED', 'LOST');

-- CreateEnum
CREATE TYPE "TicketPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('SUBMITTED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PARTS', 'RESOLVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExtracurricularStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "ExtracurricularMemberStatus" AS ENUM ('APPLIED', 'ACCEPTED', 'WAITLISTED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ExtracurricularAttendanceStatus" AS ENUM ('PRESENT', 'EXCUSED', 'ABSENT');



-- AlterTable
ALTER TABLE "room" ADD COLUMN     "bookable" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "library_policy" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "borrowerKind" "BorrowerKind" NOT NULL,
    "maxLoans" INTEGER NOT NULL,
    "loanDays" INTEGER NOT NULL,
    "maxRenewals" INTEGER NOT NULL,
    "finePerDay" INTEGER NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "library_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_item" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "publisher" TEXT,
    "publishedYear" INTEGER,
    "isbn" TEXT,
    "category" TEXT,
    "status" "CatalogStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "catalog_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_copy" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "catalogItemId" UUID NOT NULL,
    "barcode" TEXT NOT NULL,
    "location" TEXT,
    "condition" "CopyCondition" NOT NULL DEFAULT 'GOOD',
    "status" "CopyStatus" NOT NULL DEFAULT 'AVAILABLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "book_copy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "copyId" UUID NOT NULL,
    "borrowerPersonId" UUID NOT NULL,
    "borrowerKind" "BorrowerKind" NOT NULL,
    "borrowedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueOn" DATE NOT NULL,
    "renewals" INTEGER NOT NULL DEFAULT 0,
    "loanDaysSnapshot" INTEGER NOT NULL,
    "maxRenewalsSnapshot" INTEGER NOT NULL,
    "finePerDaySnapshot" INTEGER NOT NULL,
    "returnedAt" TIMESTAMP(3),
    "returnCondition" "CopyCondition",
    "lentById" UUID NOT NULL,
    "returnedById" UUID,
    "note" TEXT,

    CONSTRAINT "loan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "library_fine" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "loanId" UUID NOT NULL,
    "lateDays" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "FineStatus" NOT NULL DEFAULT 'UNPAID',
    "settledById" UUID,
    "settledAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "library_fine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_booking" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "participants" INTEGER,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "RoomBookingStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_block" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "ticketId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_block_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "assetTag" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "roomId" UUID,
    "condition" "AssetCondition" NOT NULL DEFAULT 'GOOD',
    "status" "AssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "serialNumber" TEXT,
    "acquiredOn" DATE,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_movement" (
    "id" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "fromRoomId" UUID,
    "toRoomId" UUID,
    "movedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "movedById" UUID NOT NULL,
    "note" TEXT,

    CONSTRAINT "asset_movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_ticket" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "ticketNo" TEXT NOT NULL,
    "roomId" UUID NOT NULL,
    "assetId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "roomUnsafe" BOOLEAN NOT NULL DEFAULT false,
    "priority" "TicketPriority",
    "status" "TicketStatus" NOT NULL DEFAULT 'SUBMITTED',
    "reportedById" UUID NOT NULL,
    "assigneeEmployeeId" UUID,
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_event" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" "TicketStatus",
    "toStatus" "TicketStatus",
    "note" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extracurricular" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "scheduleText" TEXT,
    "roomId" UUID,
    "capacity" INTEGER NOT NULL,
    "status" "ExtracurricularStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "extracurricular_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extracurricular_coach" (
    "id" UUID NOT NULL,
    "extracurricularId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extracurricular_coach_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extracurricular_member" (
    "id" UUID NOT NULL,
    "extracurricularId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "status" "ExtracurricularMemberStatus" NOT NULL DEFAULT 'APPLIED',
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "decisionNote" TEXT,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "extracurricular_member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extracurricular_session" (
    "id" UUID NOT NULL,
    "extracurricularId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "topic" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extracurricular_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extracurricular_attendance" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "status" "ExtracurricularAttendanceStatus" NOT NULL,
    "recordedById" UUID NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extracurricular_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "library_policy_schoolId_borrowerKind_key" ON "library_policy"("schoolId", "borrowerKind");

-- CreateIndex
CREATE INDEX "catalog_item_schoolId_title_idx" ON "catalog_item"("schoolId", "title");

-- CreateIndex
CREATE INDEX "catalog_item_schoolId_isbn_idx" ON "catalog_item"("schoolId", "isbn");

-- CreateIndex
CREATE INDEX "book_copy_catalogItemId_idx" ON "book_copy"("catalogItemId");

-- CreateIndex
CREATE UNIQUE INDEX "book_copy_schoolId_barcode_key" ON "book_copy"("schoolId", "barcode");

-- CreateIndex
CREATE INDEX "loan_borrowerPersonId_returnedAt_idx" ON "loan"("borrowerPersonId", "returnedAt");

-- CreateIndex
CREATE INDEX "loan_schoolId_dueOn_idx" ON "loan"("schoolId", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "library_fine_loanId_key" ON "library_fine"("loanId");

-- CreateIndex
CREATE INDEX "library_fine_schoolId_status_idx" ON "library_fine"("schoolId", "status");

-- CreateIndex
CREATE INDEX "room_booking_roomId_startsAt_idx" ON "room_booking"("roomId", "startsAt");

-- CreateIndex
CREATE INDEX "room_booking_schoolId_status_idx" ON "room_booking"("schoolId", "status");

-- CreateIndex
CREATE INDEX "room_booking_requestedById_idx" ON "room_booking"("requestedById");

-- CreateIndex
CREATE UNIQUE INDEX "room_block_ticketId_key" ON "room_block"("ticketId");

-- CreateIndex
CREATE INDEX "room_block_roomId_startsAt_idx" ON "room_block"("roomId", "startsAt");

-- CreateIndex
CREATE INDEX "asset_schoolId_category_idx" ON "asset"("schoolId", "category");

-- CreateIndex
CREATE INDEX "asset_roomId_idx" ON "asset"("roomId");

-- CreateIndex
CREATE UNIQUE INDEX "asset_schoolId_assetTag_key" ON "asset"("schoolId", "assetTag");

-- CreateIndex
CREATE INDEX "asset_movement_assetId_movedAt_idx" ON "asset_movement"("assetId", "movedAt");

-- CreateIndex
CREATE INDEX "maintenance_ticket_schoolId_status_idx" ON "maintenance_ticket"("schoolId", "status");

-- CreateIndex
CREATE INDEX "maintenance_ticket_assigneeEmployeeId_status_idx" ON "maintenance_ticket"("assigneeEmployeeId", "status");

-- CreateIndex
CREATE INDEX "maintenance_ticket_reportedById_idx" ON "maintenance_ticket"("reportedById");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_ticket_schoolId_ticketNo_key" ON "maintenance_ticket"("schoolId", "ticketNo");

-- CreateIndex
CREATE INDEX "ticket_event_ticketId_occurredAt_idx" ON "ticket_event"("ticketId", "occurredAt");

-- CreateIndex
CREATE INDEX "extracurricular_schoolId_status_idx" ON "extracurricular"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "extracurricular_academicYearId_code_key" ON "extracurricular"("academicYearId", "code");

-- CreateIndex
CREATE INDEX "extracurricular_coach_employeeId_idx" ON "extracurricular_coach"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "extracurricular_coach_extracurricularId_employeeId_key" ON "extracurricular_coach"("extracurricularId", "employeeId");

-- CreateIndex
CREATE INDEX "extracurricular_member_extracurricularId_status_idx" ON "extracurricular_member"("extracurricularId", "status");

-- CreateIndex
CREATE INDEX "extracurricular_member_studentId_idx" ON "extracurricular_member"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "extracurricular_session_extracurricularId_date_startTime_key" ON "extracurricular_session"("extracurricularId", "date", "startTime");

-- CreateIndex
CREATE UNIQUE INDEX "extracurricular_attendance_sessionId_studentId_key" ON "extracurricular_attendance"("sessionId", "studentId");

-- AddForeignKey
ALTER TABLE "book_copy" ADD CONSTRAINT "book_copy_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "catalog_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan" ADD CONSTRAINT "loan_copyId_fkey" FOREIGN KEY ("copyId") REFERENCES "book_copy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan" ADD CONSTRAINT "loan_borrowerPersonId_fkey" FOREIGN KEY ("borrowerPersonId") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "library_fine" ADD CONSTRAINT "library_fine_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "loan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_booking" ADD CONSTRAINT "room_booking_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_booking" ADD CONSTRAINT "room_booking_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_block" ADD CONSTRAINT "room_block_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_block" ADD CONSTRAINT "room_block_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "maintenance_ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_movement" ADD CONSTRAINT "asset_movement_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_movement" ADD CONSTRAINT "asset_movement_fromRoomId_fkey" FOREIGN KEY ("fromRoomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_movement" ADD CONSTRAINT "asset_movement_toRoomId_fkey" FOREIGN KEY ("toRoomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_ticket" ADD CONSTRAINT "maintenance_ticket_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_ticket" ADD CONSTRAINT "maintenance_ticket_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_ticket" ADD CONSTRAINT "maintenance_ticket_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_ticket" ADD CONSTRAINT "maintenance_ticket_assigneeEmployeeId_fkey" FOREIGN KEY ("assigneeEmployeeId") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_event" ADD CONSTRAINT "ticket_event_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "maintenance_ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular" ADD CONSTRAINT "extracurricular_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "academic_year"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular" ADD CONSTRAINT "extracurricular_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular_coach" ADD CONSTRAINT "extracurricular_coach_extracurricularId_fkey" FOREIGN KEY ("extracurricularId") REFERENCES "extracurricular"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular_coach" ADD CONSTRAINT "extracurricular_coach_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular_member" ADD CONSTRAINT "extracurricular_member_extracurricularId_fkey" FOREIGN KEY ("extracurricularId") REFERENCES "extracurricular"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular_member" ADD CONSTRAINT "extracurricular_member_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular_session" ADD CONSTRAINT "extracurricular_session_extracurricularId_fkey" FOREIGN KEY ("extracurricularId") REFERENCES "extracurricular"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular_attendance" ADD CONSTRAINT "extracurricular_attendance_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "extracurricular_session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracurricular_attendance" ADD CONSTRAINT "extracurricular_attendance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- R3b: aturan tambahan (ADR 0007)
ALTER TABLE "library_policy" ADD CONSTRAINT "library_policy_values" CHECK ("maxLoans" > 0 AND "loanDays" > 0 AND "maxRenewals" >= 0 AND "finePerDay" >= 0);
-- Satu pinjaman aktif per eksemplar.
CREATE UNIQUE INDEX "loan_one_active_per_copy" ON "loan" ("copyId") WHERE "returnedAt" IS NULL;
ALTER TABLE "library_fine" ADD CONSTRAINT "library_fine_amount" CHECK ("amount" >= 0 AND "lateDays" > 0);
ALTER TABLE "room_booking" ADD CONSTRAINT "room_booking_time_range" CHECK ("endsAt" > "startsAt");
ALTER TABLE "room_booking" ADD CONSTRAINT "room_booking_participants" CHECK ("participants" IS NULL OR "participants" > 0);
ALTER TABLE "room_block" ADD CONSTRAINT "room_block_time_range" CHECK ("endsAt" IS NULL OR "endsAt" > "startsAt");
ALTER TABLE "extracurricular" ADD CONSTRAINT "extracurricular_capacity" CHECK ("capacity" > 0);
ALTER TABLE "extracurricular_session" ADD CONSTRAINT "extracurricular_session_time_range" CHECK ("endTime" > "startTime");
-- Satu pendaftaran aktif per siswa per ekskul.
CREATE UNIQUE INDEX "extracurricular_member_one_active" ON "extracurricular_member" ("extracurricularId", "studentId") WHERE "status" IN ('APPLIED', 'ACCEPTED', 'WAITLISTED');
