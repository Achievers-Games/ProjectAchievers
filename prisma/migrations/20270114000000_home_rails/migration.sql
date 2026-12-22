-- Les rangées de suggestions de l'accueil, préparées après une synchronisation au lieu d'être
-- calculées pendant la visite (1 à 5 s sur le NAS).
CREATE TABLE "HomeRails" (
    "userId" TEXT NOT NULL,
    "showAdult" BOOLEAN NOT NULL,
    "suggested" JSONB NOT NULL,
    "profitable" JSONB NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL,
    "staleAt" TIMESTAMP(3),

    CONSTRAINT "HomeRails_pkey" PRIMARY KEY ("userId", "showAdult")
);

ALTER TABLE "HomeRails" ADD CONSTRAINT "HomeRails_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Le nombre de cases d'un guide, compté à l'écriture : le recompter demandait de mettre en forme
-- le guide entier (0,9 s de processeur sur le NAS pour les titres de l'accueil en anglais).
ALTER TABLE "Guide" ADD COLUMN "steps" INTEGER;
