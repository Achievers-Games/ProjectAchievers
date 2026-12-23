-- Le board de l'équipe : les tâches du site, leur journal, et l'accès de Claude.
-- CreateEnum
CREATE TYPE "BoardStatus" AS ENUM ('BACKLOG', 'DOING', 'REVIEW', 'DONE');

-- CreateEnum
CREATE TYPE "BoardType" AS ENUM ('FEATURE', 'BUG', 'CONTENT', 'OTHER');

-- CreateEnum
CREATE TYPE "BoardPriority" AS ENUM ('HIGH', 'NORMAL', 'LOW');

-- CreateEnum
CREATE TYPE "BoardEntryKind" AS ENUM ('STATUS', 'ASSIGNEE', 'NOTE');

-- AlterTable
ALTER TABLE "Feedback" ADD COLUMN     "taskId" INTEGER;

-- CreateTable
CREATE TABLE "BoardTask" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "type" "BoardType" NOT NULL DEFAULT 'FEATURE',
    "priority" "BoardPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "BoardStatus" NOT NULL DEFAULT 'BACKLOG',
    "assigneeId" TEXT,
    "link" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardEntry" (
    "id" SERIAL NOT NULL,
    "taskId" INTEGER NOT NULL,
    "author" TEXT NOT NULL,
    "claude" BOOLEAN NOT NULL DEFAULT false,
    "kind" "BoardEntryKind" NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BoardEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardToken" (
    "id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "BoardToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BoardTask_assigneeId_idx" ON "BoardTask"("assigneeId");

-- CreateIndex
CREATE INDEX "BoardEntry_taskId_idx" ON "BoardEntry"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "BoardToken_hash_key" ON "BoardToken"("hash");

-- CreateIndex
CREATE INDEX "BoardToken_userId_idx" ON "BoardToken"("userId");

-- CreateIndex
CREATE INDEX "Feedback_taskId_idx" ON "Feedback"("taskId");

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "BoardTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardTask" ADD CONSTRAINT "BoardTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardEntry" ADD CONSTRAINT "BoardEntry_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "BoardTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardToken" ADD CONSTRAINT "BoardToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

