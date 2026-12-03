ALTER TABLE "User" ADD COLUMN "bannerReward" TEXT;

CREATE TABLE "UserBanner" (
  "userId" TEXT NOT NULL,
  "banner" TEXT NOT NULL,
  "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserBanner_pkey" PRIMARY KEY ("userId", "banner"),
  CONSTRAINT "UserBanner_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
