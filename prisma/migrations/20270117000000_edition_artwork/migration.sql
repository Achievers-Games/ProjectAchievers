-- Le nom de la mise à jour d'où vient l'illustration d'une carte : un jeu peut en avoir plusieurs.

-- AlterTable
ALTER TABLE "GameEdition" ADD COLUMN     "artwork" TEXT;
