-- CreateEnum
CREATE TYPE "FeeCategory" AS ENUM ('TUITION', 'REGISTRATION', 'ACTIVITY', 'EXAM', 'TRANSPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "FeeFrequency" AS ENUM ('ONCE', 'MONTHLY', 'SEMESTER');

-- CreateEnum
CREATE TYPE "DiscountKind" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "DiscountStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('ISSUED', 'PARTIAL', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FinanceApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "InvoiceAdjustmentKind" AS ENUM ('REDUCTION', 'CANCELLATION');

-- CreateEnum
CREATE TYPE "PaymentChannel" AS ENUM ('CASH', 'BANK_TRANSFER');

-- CreateEnum
CREATE TYPE "PaymentSource" AS ENUM ('STAFF', 'GUARDIAN', 'STATEMENT');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED', 'VOIDED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'PAID');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'AMOUNT_DIFF', 'DUPLICATE', 'IGNORED');

-- CreateTable
CREATE TABLE "fee_item" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "FeeCategory" NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fee_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_plan_version" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "feeItemId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "frequency" "FeeFrequency" NOT NULL,
    "amount" INTEGER NOT NULL,
    "gradeLevelIds" UUID[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "retiredAt" TIMESTAMP(3),
    "retiredById" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_plan_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_batch" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "invoiceCount" INTEGER NOT NULL,
    "totalAmount" INTEGER NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_assessment" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "invoiceId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discount_grant" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "feeItemId" UUID,
    "kind" "DiscountKind" NOT NULL,
    "value" INTEGER NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE,
    "reason" TEXT NOT NULL,
    "status" "DiscountStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "revokedById" UUID,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT,

    CONSTRAINT "discount_grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "studentId" UUID NOT NULL,
    "batchId" UUID,
    "title" TEXT NOT NULL,
    "period" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueDate" DATE NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "total" INTEGER NOT NULL,
    "reduction" INTEGER NOT NULL DEFAULT 0,
    "paid" INTEGER NOT NULL DEFAULT 0,
    "cancelledAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_line" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "feeItemId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "lineTotal" INTEGER NOT NULL,
    "discountGrantIds" UUID[],

    CONSTRAINT "invoice_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_adjustment" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "kind" "InvoiceAdjustmentKind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "FinanceApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "invoice_adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "number" TEXT,
    "studentId" UUID NOT NULL,
    "channel" "PaymentChannel" NOT NULL,
    "source" "PaymentSource" NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "amount" INTEGER NOT NULL,
    "paidOn" DATE NOT NULL,
    "externalRef" TEXT,
    "payerName" TEXT,
    "note" TEXT,
    "preferredInvoiceId" UUID,
    "proofKey" TEXT,
    "proofMime" TEXT,
    "proofName" TEXT,
    "submittedById" UUID NOT NULL,
    "idempotencyKey" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" UUID,
    "rejectReason" TEXT,
    "rejectedById" UUID,
    "rejectedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "voidRequestedById" UUID,
    "voidRequestedAt" TIMESTAMP(3),
    "voidDecidedById" UUID,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocation" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedReason" TEXT,

    CONSTRAINT "payment_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "method" "PaymentChannel" NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "paidOn" DATE,
    "paidRef" TEXT,
    "paidById" UUID,

    CONSTRAINT "refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_statement" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "fileName" TEXT,
    "lineCount" INTEGER NOT NULL,
    "skippedCount" INTEGER NOT NULL,
    "importedById" UUID NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_statement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_match" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "statementId" UUID NOT NULL,
    "txDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "sourceRef" TEXT,
    "fingerprint" TEXT NOT NULL,
    "status" "ReconciliationStatus" NOT NULL,
    "paymentId" UUID,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_period_close" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "note" TEXT,
    "closedById" UUID NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_period_close_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_setting" (
    "schoolId" UUID NOT NULL,
    "bankName" TEXT,
    "accountNumber" TEXT,
    "accountHolder" TEXT,
    "instructions" TEXT,
    "reminderDaysBefore" INTEGER NOT NULL DEFAULT 3,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_setting_pkey" PRIMARY KEY ("schoolId")
);

-- CreateTable
CREATE TABLE "finance_sequence" (
    "schoolId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "finance_sequence_pkey" PRIMARY KEY ("schoolId","kind","year")
);

-- CreateIndex
CREATE UNIQUE INDEX "fee_item_schoolId_code_key" ON "fee_item"("schoolId", "code");

-- CreateIndex
CREATE INDEX "fee_plan_version_schoolId_academicYearId_idx" ON "fee_plan_version"("schoolId", "academicYearId");

-- CreateIndex
CREATE INDEX "billing_batch_schoolId_createdAt_idx" ON "billing_batch"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "billing_batch_planId_period_idx" ON "billing_batch"("planId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "fee_assessment_invoiceId_key" ON "fee_assessment"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "fee_assessment_planId_studentId_period_key" ON "fee_assessment"("planId", "studentId", "period");

-- CreateIndex
CREATE INDEX "discount_grant_schoolId_status_idx" ON "discount_grant"("schoolId", "status");

-- CreateIndex
CREATE INDEX "discount_grant_studentId_status_idx" ON "discount_grant"("studentId", "status");

-- CreateIndex
CREATE INDEX "invoice_schoolId_status_dueDate_idx" ON "invoice"("schoolId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "invoice_studentId_dueDate_idx" ON "invoice"("studentId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_schoolId_number_key" ON "invoice"("schoolId", "number");

-- CreateIndex
CREATE INDEX "invoice_line_invoiceId_idx" ON "invoice_line"("invoiceId");

-- CreateIndex
CREATE INDEX "invoice_adjustment_schoolId_status_idx" ON "invoice_adjustment"("schoolId", "status");

-- CreateIndex
CREATE INDEX "invoice_adjustment_invoiceId_idx" ON "invoice_adjustment"("invoiceId");

-- CreateIndex
CREATE INDEX "payment_schoolId_status_paidOn_idx" ON "payment"("schoolId", "status", "paidOn");

-- CreateIndex
CREATE INDEX "payment_studentId_status_idx" ON "payment"("studentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payment_schoolId_number_key" ON "payment"("schoolId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "payment_submittedById_idempotencyKey_key" ON "payment"("submittedById", "idempotencyKey");

-- CreateIndex
CREATE INDEX "payment_allocation_paymentId_idx" ON "payment_allocation"("paymentId");

-- CreateIndex
CREATE INDEX "payment_allocation_invoiceId_idx" ON "payment_allocation"("invoiceId");

-- CreateIndex
CREATE INDEX "refund_schoolId_status_idx" ON "refund"("schoolId", "status");

-- CreateIndex
CREATE INDEX "refund_paymentId_idx" ON "refund"("paymentId");

-- CreateIndex
CREATE INDEX "bank_statement_schoolId_importedAt_idx" ON "bank_statement"("schoolId", "importedAt");

-- CreateIndex
CREATE INDEX "reconciliation_match_schoolId_status_idx" ON "reconciliation_match"("schoolId", "status");

-- CreateIndex
CREATE INDEX "reconciliation_match_paymentId_idx" ON "reconciliation_match"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "reconciliation_match_schoolId_fingerprint_key" ON "reconciliation_match"("schoolId", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "finance_period_close_schoolId_period_key" ON "finance_period_close"("schoolId", "period");

-- AddForeignKey
ALTER TABLE "fee_plan_version" ADD CONSTRAINT "fee_plan_version_feeItemId_fkey" FOREIGN KEY ("feeItemId") REFERENCES "fee_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_plan_version" ADD CONSTRAINT "fee_plan_version_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "academic_year"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_batch" ADD CONSTRAINT "billing_batch_planId_fkey" FOREIGN KEY ("planId") REFERENCES "fee_plan_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_assessment" ADD CONSTRAINT "fee_assessment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "fee_plan_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_assessment" ADD CONSTRAINT "fee_assessment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_assessment" ADD CONSTRAINT "fee_assessment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_grant" ADD CONSTRAINT "discount_grant_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_grant" ADD CONSTRAINT "discount_grant_feeItemId_fkey" FOREIGN KEY ("feeItemId") REFERENCES "fee_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "billing_batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_feeItemId_fkey" FOREIGN KEY ("feeItemId") REFERENCES "fee_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_adjustment" ADD CONSTRAINT "invoice_adjustment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_match" ADD CONSTRAINT "reconciliation_match_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "bank_statement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_match" ADD CONSTRAINT "reconciliation_match_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Pemeriksaan nominal (ADR 0013): rupiah bulat, tidak negatif, tagihan tidak pernah dibayar/dikurangi melebihi totalnya.
ALTER TABLE "fee_plan_version" ADD CONSTRAINT "fee_plan_version_amount" CHECK ("amount" >= 0);
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_amounts" CHECK ("total" >= 0 AND "reduction" >= 0 AND "paid" >= 0 AND "paid" + "reduction" <= "total");
ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_amounts" CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "discount" >= 0 AND "lineTotal" = "quantity" * "unitPrice" - "discount" AND "lineTotal" >= 0);
ALTER TABLE "invoice_adjustment" ADD CONSTRAINT "invoice_adjustment_amount" CHECK ("amount" >= 0);
ALTER TABLE "discount_grant" ADD CONSTRAINT "discount_grant_value" CHECK ("value" > 0 AND ("kind" <> 'PERCENT' OR "value" <= 100));
ALTER TABLE "discount_grant" ADD CONSTRAINT "discount_grant_date_range" CHECK ("validTo" IS NULL OR "validTo" >= "validFrom");
ALTER TABLE "payment" ADD CONSTRAINT "payment_amount" CHECK ("amount" > 0);
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_amount" CHECK ("amount" > 0);
ALTER TABLE "refund" ADD CONSTRAINT "refund_amount" CHECK ("amount" > 0);
ALTER TABLE "finance_setting" ADD CONSTRAINT "finance_setting_reminder" CHECK ("reminderDaysBefore" BETWEEN 0 AND 30);
