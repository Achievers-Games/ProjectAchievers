-- L'avis d'un joueur sur un jeu : une note sur 20, une difficulté sur 10 et un texte, ces deux
-- derniers facultatifs. Les moyennes réunissent toutes les versions du jeu.
CREATE TABLE "GameReview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "rating" DOUBLE PRECISION NOT NULL,
    "difficulty" DOUBLE PRECISION,
    "contentMd" TEXT,
    "locale" TEXT,
    "status" "ContentStatus" NOT NULL DEFAULT 'PUBLISHED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GameReview_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GameReview_rating_check" CHECK ("rating" BETWEEN 0 AND 20),
    CONSTRAINT "GameReview_difficulty_check" CHECK ("difficulty" BETWEEN 0 AND 10)
);

CREATE UNIQUE INDEX "GameReview_userId_gameId_key" ON "GameReview"("userId", "gameId");
CREATE INDEX "GameReview_gameId_idx" ON "GameReview"("gameId");

ALTER TABLE "GameReview" ADD CONSTRAINT "GameReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GameReview" ADD CONSTRAINT "GameReview_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "Game"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ContentTranslation" ADD COLUMN "reviewId" TEXT;
CREATE UNIQUE INDEX "ContentTranslation_reviewId_locale_key" ON "ContentTranslation"("reviewId", "locale");
ALTER TABLE "ContentTranslation" ADD CONSTRAINT "ContentTranslation_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "GameReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TYPE "ReportTarget" ADD VALUE 'REVIEW';
