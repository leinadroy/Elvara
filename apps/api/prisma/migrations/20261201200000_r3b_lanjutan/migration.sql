-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('WAITING', 'READY', 'FULFILLED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DigitalAudience" AS ENUM ('ALL', 'STAFF', 'STUDENTS');



-- AlterTable
ALTER TABLE "maintenance_ticket" ADD COLUMN     "planId" UUID;

-- CreateTable
CREATE TABLE "reservation" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "catalogItemId" UUID NOT NULL,
    "borrowerPersonId" UUID NOT NULL,
    "borrowerKind" "BorrowerKind" NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'WAITING',
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "copyId" UUID,
    "readyAt" TIMESTAMP(3),
    "holdUntil" DATE,
    "closedAt" TIMESTAMP(3),
    "loanId" UUID,

    CONSTRAINT "reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "digital_resource" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "catalogItemId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "audience" "DigitalAudience" NOT NULL DEFAULT 'ALL',
    "rightsNote" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "digital_resource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_plan" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "checklist" TEXT NOT NULL,
    "intervalDays" INTEGER NOT NULL,
    "nextDueOn" DATE NOT NULL,
    "assigneeEmployeeId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "postponeReason" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_material" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,
    "unitCost" INTEGER NOT NULL,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_material_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reservation_catalogItemId_status_queuedAt_idx" ON "reservation"("catalogItemId", "status", "queuedAt");

-- CreateIndex
CREATE INDEX "reservation_borrowerPersonId_status_idx" ON "reservation"("borrowerPersonId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "digital_resource_storageKey_key" ON "digital_resource"("storageKey");

-- CreateIndex
CREATE INDEX "digital_resource_schoolId_isActive_idx" ON "digital_resource"("schoolId", "isActive");

-- CreateIndex
CREATE INDEX "maintenance_plan_schoolId_isActive_nextDueOn_idx" ON "maintenance_plan"("schoolId", "isActive", "nextDueOn");

-- CreateIndex
CREATE INDEX "ticket_material_ticketId_idx" ON "ticket_material"("ticketId");

-- AddForeignKey
ALTER TABLE "maintenance_ticket" ADD CONSTRAINT "maintenance_ticket_planId_fkey" FOREIGN KEY ("planId") REFERENCES "maintenance_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "catalog_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_borrowerPersonId_fkey" FOREIGN KEY ("borrowerPersonId") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_copyId_fkey" FOREIGN KEY ("copyId") REFERENCES "book_copy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "digital_resource" ADD CONSTRAINT "digital_resource_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "catalog_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_plan" ADD CONSTRAINT "maintenance_plan_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_plan" ADD CONSTRAINT "maintenance_plan_assigneeEmployeeId_fkey" FOREIGN KEY ("assigneeEmployeeId") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_material" ADD CONSTRAINT "ticket_material_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "maintenance_ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- R3b lanjutan: aturan tambahan (ADR 0007)
-- Satu reservasi aktif per peminjam per judul.
CREATE UNIQUE INDEX "reservation_one_active" ON "reservation" ("catalogItemId", "borrowerPersonId") WHERE "status" IN ('WAITING', 'READY');
-- Satu eksemplar disimpan untuk paling banyak satu reservasi.
CREATE UNIQUE INDEX "reservation_one_hold_per_copy" ON "reservation" ("copyId") WHERE "status" = 'READY';
ALTER TABLE "maintenance_plan" ADD CONSTRAINT "maintenance_plan_interval" CHECK ("intervalDays" BETWEEN 1 AND 3650);
ALTER TABLE "ticket_material" ADD CONSTRAINT "ticket_material_values" CHECK ("quantity" > 0 AND "unitCost" >= 0);
-- Satu tiket terbuka per rencana pemeliharaan.
CREATE UNIQUE INDEX "maintenance_ticket_one_open_per_plan" ON "maintenance_ticket" ("planId") WHERE "status" NOT IN ('CLOSED', 'CANCELLED');
