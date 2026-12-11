-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatarKey" TEXT,
ADD COLUMN     "avatarMimeType" TEXT,
ADD COLUMN     "institutionalEmail" TEXT,
ADD COLUMN     "institutionalEmailVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "phone" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_institutionalEmail_key" ON "User"("institutionalEmail");
