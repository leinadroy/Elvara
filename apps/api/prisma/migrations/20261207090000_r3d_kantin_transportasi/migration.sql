-- CreateEnum
CREATE TYPE "MenuCategory" AS ENUM ('FOOD', 'DRINK', 'SNACK');

-- CreateEnum
CREATE TYPE "MenuItemStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'HIDDEN');

-- CreateEnum
CREATE TYPE "CanteenOrderStatus" AS ENUM ('PLACED', 'READY', 'PICKED_UP', 'CANCELLED', 'NOT_PICKED_UP');

-- CreateEnum
CREATE TYPE "TransportDirection" AS ENUM ('MORNING', 'AFTERNOON', 'BOTH');

-- CreateEnum
CREATE TYPE "TransportEnrollmentStatus" AS ENUM ('APPLIED', 'ACCEPTED', 'WAITLISTED', 'REJECTED', 'ENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('SCHEDULED', 'DEPARTED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RiderStatus" AS ENUM ('SCHEDULED', 'BOARDED', 'ALIGHTED', 'NOT_BOARDED', 'SKIPPED', 'REMOVED');

-- CreateEnum
CREATE TYPE "NotBoardedReason" AS ENUM ('ABSENT', 'OWN_PICKUP', 'EXIT_PERMIT', 'OTHER');

-- CreateEnum
CREATE TYPE "BoardingKind" AS ENUM ('BOARDED', 'ALIGHTED', 'NOT_BOARDED', 'CORRECTED');

-- AlterEnum
ALTER TYPE "RoleKey" ADD VALUE 'CANTEEN';

-- DropForeignKey
ALTER TABLE "room" DROP CONSTRAINT "rooms_floor_same_building";

-- DropIndex
DROP INDEX "floors_id_building";

-- CreateTable
CREATE TABLE "canteen_tenant" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "location" TEXT,
    "contactName" TEXT,
    "contactPhone" TEXT,
    "contractFrom" DATE NOT NULL,
    "contractUntil" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canteen_tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canteen_tenant_member" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "canteen_tenant_member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_item" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" "MenuCategory" NOT NULL,
    "description" TEXT,
    "allergens" TEXT[],
    "price" INTEGER NOT NULL,
    "status" "MenuItemStatus" NOT NULL DEFAULT 'PENDING',
    "statusNote" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menu_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_price_version" (
    "id" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "price" INTEGER NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID NOT NULL,

    CONSTRAINT "menu_price_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_sold_out" (
    "id" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_sold_out_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canteen_pickup_window" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "orderCutoff" TEXT NOT NULL,
    "pickupStart" TEXT NOT NULL,
    "pickupEnd" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canteen_pickup_window_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canteen_order" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "orderedById" UUID NOT NULL,
    "date" DATE NOT NULL,
    "windowId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "status" "CanteenOrderStatus" NOT NULL DEFAULT 'PLACED',
    "total" INTEGER NOT NULL,
    "idempotencyKey" TEXT,
    "cancelReason" TEXT,
    "cancelledById" UUID,
    "readyAt" TIMESTAMP(3),
    "pickedUpAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canteen_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canteen_order_line" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "canteen_order_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_vehicle" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "seatCapacity" INTEGER NOT NULL,
    "assetId" UUID,
    "outOfService" BOOLEAN NOT NULL DEFAULT false,
    "serviceNote" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "school_vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_stop" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "landmark" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_stop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_route" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultVehicleId" UUID,
    "driverName" TEXT,
    "driverPhone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_route_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_route_version" (
    "id" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_route_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_route_stop" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "stopId" UUID NOT NULL,
    "stopOrder" INTEGER NOT NULL,
    "morningTime" TEXT NOT NULL,
    "afternoonTime" TEXT NOT NULL,

    CONSTRAINT "transport_route_stop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_route_staff" (
    "id" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "validFrom" DATE NOT NULL,
    "validUntil" DATE,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_route_staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_enrollment" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "pickupStopId" UUID,
    "dropoffStopId" UUID,
    "direction" "TransportDirection" NOT NULL,
    "weekdays" INTEGER[],
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "status" "TransportEnrollmentStatus" NOT NULL DEFAULT 'APPLIED',
    "handover" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "replacesId" UUID,
    "appliedById" UUID NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_enrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_skip" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "direction" "TransportDirection" NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_skip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_trip" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "direction" "TransportDirection" NOT NULL,
    "vehicleId" UUID,
    "driverName" TEXT,
    "escortEmployeeId" UUID,
    "status" "TripStatus" NOT NULL DEFAULT 'SCHEDULED',
    "cancelReason" TEXT,
    "delayMinutes" INTEGER,
    "departedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "overdueNotifiedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_trip_rider" (
    "id" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "enrollmentId" UUID,
    "stopId" UUID,
    "status" "RiderStatus" NOT NULL DEFAULT 'SCHEDULED',
    "notBoardedReason" "NotBoardedReason",
    "note" TEXT,
    "handover" BOOLEAN NOT NULL DEFAULT false,
    "handoverTo" TEXT,
    "boardedAt" TIMESTAMP(3),
    "alightedAt" TIMESTAMP(3),
    "changeReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_trip_rider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_boarding_event" (
    "id" UUID NOT NULL,
    "riderId" UUID NOT NULL,
    "kind" "BoardingKind" NOT NULL,
    "stopId" UUID,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID NOT NULL,
    "clientKey" TEXT NOT NULL,
    "fromStatus" "RiderStatus",
    "toStatus" "RiderStatus" NOT NULL,
    "note" TEXT,

    CONSTRAINT "transport_boarding_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "canteen_tenant_schoolId_name_key" ON "canteen_tenant"("schoolId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "canteen_tenant_schoolId_code_key" ON "canteen_tenant"("schoolId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "canteen_tenant_member_personId_key" ON "canteen_tenant_member"("personId");

-- CreateIndex
CREATE INDEX "canteen_tenant_member_tenantId_idx" ON "canteen_tenant_member"("tenantId");

-- CreateIndex
CREATE INDEX "menu_item_tenantId_status_idx" ON "menu_item"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "menu_item_tenantId_name_key" ON "menu_item"("tenantId", "name");

-- CreateIndex
CREATE INDEX "menu_price_version_menuItemId_validFrom_idx" ON "menu_price_version"("menuItemId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "menu_sold_out_menuItemId_date_key" ON "menu_sold_out"("menuItemId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "canteen_pickup_window_schoolId_name_key" ON "canteen_pickup_window"("schoolId", "name");

-- CreateIndex
CREATE INDEX "canteen_order_schoolId_date_status_idx" ON "canteen_order"("schoolId", "date", "status");

-- CreateIndex
CREATE INDEX "canteen_order_studentId_date_idx" ON "canteen_order"("studentId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "canteen_order_tenantId_date_seq_key" ON "canteen_order"("tenantId", "date", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "canteen_order_orderedById_idempotencyKey_key" ON "canteen_order"("orderedById", "idempotencyKey");

-- CreateIndex
CREATE INDEX "canteen_order_line_orderId_idx" ON "canteen_order_line"("orderId");

-- CreateIndex
CREATE INDEX "canteen_order_line_menuItemId_idx" ON "canteen_order_line"("menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "school_vehicle_vehicleId_key" ON "school_vehicle"("vehicleId");

-- CreateIndex
CREATE UNIQUE INDEX "school_vehicle_assetId_key" ON "school_vehicle"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "school_vehicle_schoolId_label_key" ON "school_vehicle"("schoolId", "label");

-- CreateIndex
CREATE UNIQUE INDEX "transport_stop_schoolId_name_key" ON "transport_stop"("schoolId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "transport_route_schoolId_code_key" ON "transport_route"("schoolId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "transport_route_version_routeId_versionNo_key" ON "transport_route_version"("routeId", "versionNo");

-- CreateIndex
CREATE UNIQUE INDEX "transport_route_version_routeId_effectiveFrom_key" ON "transport_route_version"("routeId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "transport_route_stop_versionId_stopOrder_key" ON "transport_route_stop"("versionId", "stopOrder");

-- CreateIndex
CREATE UNIQUE INDEX "transport_route_stop_versionId_stopId_key" ON "transport_route_stop"("versionId", "stopId");

-- CreateIndex
CREATE INDEX "transport_route_staff_routeId_idx" ON "transport_route_staff"("routeId");

-- CreateIndex
CREATE INDEX "transport_route_staff_employeeId_idx" ON "transport_route_staff"("employeeId");

-- CreateIndex
CREATE INDEX "transport_enrollment_schoolId_status_idx" ON "transport_enrollment"("schoolId", "status");

-- CreateIndex
CREATE INDEX "transport_enrollment_routeId_status_idx" ON "transport_enrollment"("routeId", "status");

-- CreateIndex
CREATE INDEX "transport_enrollment_studentId_idx" ON "transport_enrollment"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "transport_skip_studentId_date_direction_key" ON "transport_skip"("studentId", "date", "direction");

-- CreateIndex
CREATE INDEX "transport_trip_schoolId_date_idx" ON "transport_trip"("schoolId", "date");

-- CreateIndex
CREATE INDEX "transport_trip_escortEmployeeId_date_idx" ON "transport_trip"("escortEmployeeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "transport_trip_routeId_date_direction_key" ON "transport_trip"("routeId", "date", "direction");

-- CreateIndex
CREATE INDEX "transport_trip_rider_studentId_idx" ON "transport_trip_rider"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "transport_trip_rider_tripId_studentId_key" ON "transport_trip_rider"("tripId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "transport_boarding_event_clientKey_key" ON "transport_boarding_event"("clientKey");

-- CreateIndex
CREATE INDEX "transport_boarding_event_riderId_occurredAt_idx" ON "transport_boarding_event"("riderId", "occurredAt");

-- AddForeignKey
ALTER TABLE "canteen_tenant_member" ADD CONSTRAINT "canteen_tenant_member_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "canteen_tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_tenant_member" ADD CONSTRAINT "canteen_tenant_member_personId_fkey" FOREIGN KEY ("personId") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_item" ADD CONSTRAINT "menu_item_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "canteen_tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_price_version" ADD CONSTRAINT "menu_price_version_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_sold_out" ADD CONSTRAINT "menu_sold_out_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_order" ADD CONSTRAINT "canteen_order_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "canteen_tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_order" ADD CONSTRAINT "canteen_order_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_order" ADD CONSTRAINT "canteen_order_windowId_fkey" FOREIGN KEY ("windowId") REFERENCES "canteen_pickup_window"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_order_line" ADD CONSTRAINT "canteen_order_line_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "canteen_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_order_line" ADD CONSTRAINT "canteen_order_line_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_vehicle" ADD CONSTRAINT "school_vehicle_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_vehicle" ADD CONSTRAINT "school_vehicle_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_route" ADD CONSTRAINT "transport_route_defaultVehicleId_fkey" FOREIGN KEY ("defaultVehicleId") REFERENCES "school_vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_route_version" ADD CONSTRAINT "transport_route_version_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "transport_route"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_route_stop" ADD CONSTRAINT "transport_route_stop_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "transport_route_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_route_stop" ADD CONSTRAINT "transport_route_stop_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "transport_stop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_route_staff" ADD CONSTRAINT "transport_route_staff_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "transport_route"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_route_staff" ADD CONSTRAINT "transport_route_staff_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_enrollment" ADD CONSTRAINT "transport_enrollment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_enrollment" ADD CONSTRAINT "transport_enrollment_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "transport_route"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_enrollment" ADD CONSTRAINT "transport_enrollment_pickupStopId_fkey" FOREIGN KEY ("pickupStopId") REFERENCES "transport_stop"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_enrollment" ADD CONSTRAINT "transport_enrollment_dropoffStopId_fkey" FOREIGN KEY ("dropoffStopId") REFERENCES "transport_stop"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_skip" ADD CONSTRAINT "transport_skip_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip" ADD CONSTRAINT "transport_trip_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "transport_route"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip" ADD CONSTRAINT "transport_trip_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "transport_route_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip" ADD CONSTRAINT "transport_trip_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "school_vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip" ADD CONSTRAINT "transport_trip_escortEmployeeId_fkey" FOREIGN KEY ("escortEmployeeId") REFERENCES "employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip_rider" ADD CONSTRAINT "transport_trip_rider_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "transport_trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip_rider" ADD CONSTRAINT "transport_trip_rider_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip_rider" ADD CONSTRAINT "transport_trip_rider_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "transport_enrollment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_trip_rider" ADD CONSTRAINT "transport_trip_rider_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "transport_stop"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_boarding_event" ADD CONSTRAINT "transport_boarding_event_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "transport_trip_rider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Satu pesanan aktif per siswa, jendela, tanggal, dan tenant (ADR 0011).
CREATE UNIQUE INDEX "canteen_order_one_active" ON "canteen_order"("studentId", "windowId", "date", "tenantId") WHERE "status" IN ('PLACED', 'READY', 'PICKED_UP');

-- Satu pendaftaran antar-jemput aktif per siswa; pengajuan pindah (replacesId terisi) dijaga di service.
CREATE UNIQUE INDEX "transport_enrollment_one_active" ON "transport_enrollment"("studentId") WHERE "status" IN ('APPLIED', 'ACCEPTED', 'WAITLISTED') AND "replacesId" IS NULL;
