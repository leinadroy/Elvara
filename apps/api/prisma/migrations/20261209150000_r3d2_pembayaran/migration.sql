-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('INVOICE', 'CANTEEN_TOPUP');

-- CreateEnum
CREATE TYPE "CanteenPaymentMethod" AS ENUM ('CASH', 'WALLET');

-- CreateEnum
CREATE TYPE "CanteenWalletEntryKind" AS ENUM ('TOPUP', 'ORDER', 'ORDER_RETURN', 'REFUND', 'REFUND_RETURN', 'VOID');

-- DropForeignKey
ALTER TABLE "billing_batch" DROP CONSTRAINT "billing_batch_planId_fkey";

-- AlterTable
ALTER TABLE "billing_batch" ADD COLUMN     "feeItemId" UUID,
ADD COLUMN     "label" TEXT,
ALTER COLUMN "planId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "canteen_order" ADD COLUMN     "paymentMethod" "CanteenPaymentMethod" NOT NULL DEFAULT 'CASH',
ADD COLUMN     "settlementId" UUID;

-- AlterTable
ALTER TABLE "payment" ADD COLUMN     "purpose" "PaymentPurpose" NOT NULL DEFAULT 'INVOICE';

-- AlterTable
ALTER TABLE "transport_route" ADD COLUMN     "feeOneWay" INTEGER,
ADD COLUMN     "feeRoundTrip" INTEGER;

-- CreateTable
CREATE TABLE "canteen_wallet" (
    "studentId" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "dailyLimit" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canteen_wallet_pkey" PRIMARY KEY ("studentId")
);

-- CreateTable
CREATE TABLE "canteen_wallet_entry" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "kind" "CanteenWalletEntryKind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "orderId" UUID,
    "paymentId" UUID,
    "refundId" UUID,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "canteen_wallet_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canteen_settlement" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "untilDate" DATE NOT NULL,
    "orderCount" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidOn" DATE,
    "paidRef" TEXT,
    "paidById" UUID,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "canteen_settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_charge" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "direction" "TransportDirection" NOT NULL,
    "amount" INTEGER NOT NULL,
    "invoiceId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_charge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "canteen_wallet_schoolId_idx" ON "canteen_wallet"("schoolId");

-- CreateIndex
CREATE INDEX "canteen_wallet_entry_studentId_createdAt_idx" ON "canteen_wallet_entry"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "canteen_wallet_entry_schoolId_kind_createdAt_idx" ON "canteen_wallet_entry"("schoolId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "canteen_settlement_schoolId_createdAt_idx" ON "canteen_settlement"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "canteen_settlement_tenantId_createdAt_idx" ON "canteen_settlement"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "transport_charge_invoiceId_key" ON "transport_charge"("invoiceId");

-- CreateIndex
CREATE INDEX "transport_charge_schoolId_period_idx" ON "transport_charge"("schoolId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "transport_charge_studentId_period_key" ON "transport_charge"("studentId", "period");

-- CreateIndex
CREATE INDEX "canteen_order_tenantId_paymentMethod_settlementId_idx" ON "canteen_order"("tenantId", "paymentMethod", "settlementId");

-- AddForeignKey
ALTER TABLE "canteen_order" ADD CONSTRAINT "canteen_order_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "canteen_settlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_batch" ADD CONSTRAINT "billing_batch_planId_fkey" FOREIGN KEY ("planId") REFERENCES "fee_plan_version"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_batch" ADD CONSTRAINT "billing_batch_feeItemId_fkey" FOREIGN KEY ("feeItemId") REFERENCES "fee_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_wallet" ADD CONSTRAINT "canteen_wallet_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_wallet_entry" ADD CONSTRAINT "canteen_wallet_entry_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_wallet_entry" ADD CONSTRAINT "canteen_wallet_entry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "canteen_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_wallet_entry" ADD CONSTRAINT "canteen_wallet_entry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_wallet_entry" ADD CONSTRAINT "canteen_wallet_entry_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "refund"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_settlement" ADD CONSTRAINT "canteen_settlement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "canteen_tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_charge" ADD CONSTRAINT "transport_charge_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_charge" ADD CONSTRAINT "transport_charge_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "transport_enrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_charge" ADD CONSTRAINT "transport_charge_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "transport_route"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_charge" ADD CONSTRAINT "transport_charge_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Aturan R3d-2 (ADR 0014)
ALTER TABLE "canteen_wallet" ADD CONSTRAINT "canteen_wallet_balance_check" CHECK ("balance" >= 0 AND ("dailyLimit" IS NULL OR "dailyLimit" > 0));
ALTER TABLE "canteen_wallet_entry" ADD CONSTRAINT "canteen_wallet_entry_balance_check" CHECK ("balanceAfter" >= 0 AND "amount" <> 0);
ALTER TABLE "canteen_settlement" ADD CONSTRAINT "canteen_settlement_amount_check" CHECK ("amount" >= 0 AND "orderCount" >= 0);
ALTER TABLE "transport_route" ADD CONSTRAINT "transport_route_fee_check" CHECK (("feeRoundTrip" IS NULL OR "feeRoundTrip" > 0) AND ("feeOneWay" IS NULL OR "feeOneWay" > 0));
ALTER TABLE "transport_charge" ADD CONSTRAINT "transport_charge_amount_check" CHECK ("amount" >= 0);
ALTER TABLE "billing_batch" ADD CONSTRAINT "billing_batch_source_check" CHECK ("planId" IS NOT NULL OR "feeItemId" IS NOT NULL);
