-- Borne « vus jusqu'à » des annonces de succès. Les comptes existants partent d'aujourd'hui :
-- l'ancien rattrapage, trois succès par visite, laissait des semaines d'annonces en attente.
ALTER TABLE "User" ADD COLUMN "unlocksSeenAt" TIMESTAMP(3);
UPDATE "User" SET "unlocksSeenAt" = CURRENT_TIMESTAMP;
