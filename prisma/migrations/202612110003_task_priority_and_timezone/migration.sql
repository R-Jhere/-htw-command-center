-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';

-- AlterTable
ALTER TABLE "Task" ALTER COLUMN "priority" SET DEFAULT 'Medium';

-- Backfill existing tasks non-destructively
UPDATE "Task" SET "priority" = 'Critical' WHERE "priority" = 'Urgent';
UPDATE "Task" SET "priority" = 'Medium' WHERE "priority" IS NULL OR "priority" NOT IN ('Critical', 'High', 'Medium', 'Low');

-- CreateIndex
CREATE INDEX "Task_eventId_assignedUserId_archived_idx" ON "Task"("eventId", "assignedUserId", "archived");

-- CreateIndex
CREATE INDEX "Task_eventId_departmentId_archived_idx" ON "Task"("eventId", "departmentId", "archived");

-- CreateIndex
CREATE INDEX "Task_eventId_priority_archived_idx" ON "Task"("eventId", "priority", "archived");
