-- AlterTable
ALTER TABLE "Clan" ADD COLUMN     "backgroundGameId" TEXT,
ADD COLUMN     "bannerGameId" TEXT,
ADD COLUMN     "frameChoice" TEXT;

-- AddForeignKey
ALTER TABLE "Clan" ADD CONSTRAINT "Clan_bannerGameId_fkey" FOREIGN KEY ("bannerGameId") REFERENCES "Game"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Clan" ADD CONSTRAINT "Clan_backgroundGameId_fkey" FOREIGN KEY ("backgroundGameId") REFERENCES "Game"("id") ON DELETE SET NULL ON UPDATE CASCADE;
