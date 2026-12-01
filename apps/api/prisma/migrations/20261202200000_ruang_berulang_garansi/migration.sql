-- CreateEnum
CREATE TYPE "RoomBookingCategory" AS ENUM ('GENERAL', 'ACADEMIC');



-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "purchasePrice" INTEGER,
ADD COLUMN     "vendor" TEXT,
ADD COLUMN     "warrantyUntil" DATE;

-- AlterTable
ALTER TABLE "room_booking" ADD COLUMN     "category" "RoomBookingCategory" NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "seriesId" UUID;

-- CreateTable
CREATE TABLE "asset_document" (
    "id" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_document_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_document_storageKey_key" ON "asset_document"("storageKey");

-- CreateIndex
CREATE INDEX "asset_document_assetId_idx" ON "asset_document"("assetId");

-- CreateIndex
CREATE INDEX "room_booking_seriesId_idx" ON "room_booking"("seriesId");

-- AddForeignKey
ALTER TABLE "asset_document" ADD CONSTRAINT "asset_document_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Harga perolehan tidak negatif.
ALTER TABLE "asset" ADD CONSTRAINT "asset_purchase_price" CHECK ("purchasePrice" IS NULL OR "purchasePrice" >= 0);
