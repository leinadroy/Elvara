-- Status pengiriman email undangan akun.
ALTER TABLE "account_invitation" ADD COLUMN     "emailError" TEXT,
ADD COLUMN     "emailSentAt" TIMESTAMP(3);
