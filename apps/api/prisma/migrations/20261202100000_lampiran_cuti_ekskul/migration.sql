-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'GIVEN', 'DECLINED', 'REVOKED');

-- CreateEnum
CREATE TYPE "ConsentDecision" AS ENUM ('GIVEN', 'DECLINED', 'REVOKED');

-- CreateEnum
CREATE TYPE "AchievementLevel" AS ENUM ('SCHOOL', 'DISTRICT', 'REGENCY', 'PROVINCE', 'NATIONAL', 'INTERNATIONAL');

-- CreateEnum
CREATE TYPE "AchievementStatus" AS ENUM ('SUBMITTED', 'VERIFIED', 'REJECTED');



-- AlterTable
ALTER TABLE "extracurricular" ADD COLUMN     "requiresConsent" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "extracurricular_member" ADD COLUMN     "consentStatus" "ConsentStatus" NOT NULL DEFAULT 'NOT_REQUIRED';

-- AlterTable
ALTER TABLE "leave_type" ADD COLUMN     "requiresAttachment" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "leave_attachment" (
    "id" UUID NOT NULL,
    "leaveRequestId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_consent" (
    "id" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "guardianId" UUID NOT NULL,
    "decision" "ConsentDecision" NOT NULL,
    "note" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guardian_consent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "achievement" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "extracurricularId" UUID,
    "title" TEXT NOT NULL,
    "level" "AchievementLevel" NOT NULL,
    "result" TEXT NOT NULL,
    "organizer" TEXT,
    "eventDate" DATE NOT NULL,
    "status" "AchievementStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submittedById" UUID NOT NULL,
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMP(3),
    "verifyNote" TEXT,
    "proofFileName" TEXT,
    "proofMimeType" TEXT,
    "proofSizeBytes" INTEGER,
    "proofStorageKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "achievement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_attachment_storageKey_key" ON "leave_attachment"("storageKey");

-- CreateIndex
CREATE INDEX "leave_attachment_leaveRequestId_idx" ON "leave_attachment"("leaveRequestId");

-- CreateIndex
CREATE INDEX "guardian_consent_memberId_decidedAt_idx" ON "guardian_consent"("memberId", "decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "achievement_proofStorageKey_key" ON "achievement"("proofStorageKey");

-- CreateIndex
CREATE INDEX "achievement_studentId_status_idx" ON "achievement"("studentId", "status");

-- CreateIndex
CREATE INDEX "achievement_schoolId_status_idx" ON "achievement"("schoolId", "status");

-- CreateIndex
CREATE INDEX "achievement_extracurricularId_idx" ON "achievement"("extracurricularId");

-- AddForeignKey
ALTER TABLE "leave_attachment" ADD CONSTRAINT "leave_attachment_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "leave_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_consent" ADD CONSTRAINT "guardian_consent_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "extracurricular_member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_consent" ADD CONSTRAINT "guardian_consent_guardianId_fkey" FOREIGN KEY ("guardianId") REFERENCES "guardian"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "achievement" ADD CONSTRAINT "achievement_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "achievement" ADD CONSTRAINT "achievement_extracurricularId_fkey" FOREIGN KEY ("extracurricularId") REFERENCES "extracurricular"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Lampiran cuti dan ekskul lanjutan: aturan tambahan
ALTER TABLE "achievement" ADD CONSTRAINT "achievement_proof_complete" CHECK (("proofStorageKey" IS NULL) = ("proofFileName" IS NULL));
