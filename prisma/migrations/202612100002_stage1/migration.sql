-- DropIndex
DROP INDEX "ImportBatch_checksum_key";

-- AlterTable
ALTER TABLE "Invitation" ADD COLUMN     "customRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "customRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Department" ADD COLUMN     "createdBy" TEXT;

-- AlterTable
ALTER TABLE "Volunteer" ADD COLUMN     "createdBy" TEXT;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "createdBy" TEXT;

-- AlterTable
ALTER TABLE "Sponsor" ADD COLUMN     "createdBy" TEXT;

-- AlterTable
ALTER TABLE "BudgetCategory" ADD COLUMN     "createdBy" TEXT,
ADD COLUMN     "derivedFrom" TEXT;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "vendorId" TEXT;

-- AlterTable
ALTER TABLE "InventoryItem" ADD COLUMN     "createdBy" TEXT,
ADD COLUMN     "extraQuantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "quantityBasis" TEXT NOT NULL DEFAULT 'Fixed',
ADD COLUMN     "unitsPerParticipant" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "PrizeAward" ADD COLUMN     "createdBy" TEXT;

-- AlterTable
ALTER TABLE "Approval" ADD COLUMN     "createdBy" TEXT;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "departmentId" TEXT;

-- AlterTable
ALTER TABLE "SponsorPackage" ADD COLUMN     "createdBy" TEXT;

-- AlterTable
ALTER TABLE "Funding" ADD COLUMN     "createdBy" TEXT;

-- AlterTable
ALTER TABLE "SponsorPayment" ADD COLUMN     "opportunityId" TEXT,
ADD COLUMN     "reversesId" TEXT;

-- AlterTable
ALTER TABLE "InventoryOrder" ADD COLUMN     "vendorId" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "eventId" TEXT,
ADD COLUMN     "rollbackAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Vendor" (
    "createdBy" TEXT,
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessRole" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorContact" (
    "id" TEXT NOT NULL,
    "sponsorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "position" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SponsorContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorshipOpportunity" (
    "id" TEXT NOT NULL,
    "sponsorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "package" TEXT,
    "requestedPaise" INTEGER NOT NULL DEFAULT 0,
    "committedPaise" INTEGER NOT NULL DEFAULT 0,
    "contributionType" TEXT NOT NULL DEFAULT 'Cash',
    "stage" TEXT NOT NULL DEFAULT 'Lead identified',
    "nextFollowUp" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SponsorshipOpportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundingReceipt" (
    "id" TEXT NOT NULL,
    "fundingId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "receivedAt" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "recordedBy" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "reversesId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FundingReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentLink" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Vendor_eventId_archived_idx" ON "Vendor"("eventId", "archived");

-- CreateIndex
CREATE UNIQUE INDEX "AccessRole_eventId_name_key" ON "AccessRole"("eventId", "name");

-- CreateIndex
CREATE INDEX "SponsorContact_sponsorId_idx" ON "SponsorContact"("sponsorId");

-- CreateIndex
CREATE INDEX "SponsorshipOpportunity_sponsorId_idx" ON "SponsorshipOpportunity"("sponsorId");

-- CreateIndex
CREATE UNIQUE INDEX "FundingReceipt_idempotencyKey_key" ON "FundingReceipt"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "FundingReceipt_reversesId_key" ON "FundingReceipt"("reversesId");

-- CreateIndex
CREATE INDEX "FundingReceipt_fundingId_idx" ON "FundingReceipt"("fundingId");

-- CreateIndex
CREATE INDEX "DocumentLink_module_recordId_idx" ON "DocumentLink"("module", "recordId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentLink_documentId_module_recordId_key" ON "DocumentLink"("documentId", "module", "recordId");

-- CreateIndex
CREATE UNIQUE INDEX "SponsorPayment_reversesId_key" ON "SponsorPayment"("reversesId");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorPayment" ADD CONSTRAINT "SponsorPayment_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SponsorshipOpportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryOrder" ADD CONSTRAINT "InventoryOrder_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessRole" ADD CONSTRAINT "AccessRole_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorContact" ADD CONSTRAINT "SponsorContact_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Sponsor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipOpportunity" ADD CONSTRAINT "SponsorshipOpportunity_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Sponsor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundingReceipt" ADD CONSTRAINT "FundingReceipt_fundingId_fkey" FOREIGN KEY ("fundingId") REFERENCES "Funding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentLink" ADD CONSTRAINT "DocumentLink_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Explicit source mapping: names are only used once while upgrading imported data.
UPDATE "BudgetCategory" SET "derivedFrom" = 'prizes'
WHERE "source"->>'worksheet' = 'Budget & Expenses' AND "name" LIKE 'Prize pool%';
UPDATE "BudgetCategory" SET "derivedFrom" = 'inventory'
WHERE "source"->>'worksheet' = 'Budget & Expenses' AND "name" = 'Goodies and merchandise';
UPDATE "InventoryItem" SET "quantityBasis" = 'Participants', "unitsPerParticipant" = 1
WHERE "source"->>'worksheet' = 'Goodies & Inventory' AND COALESCE("source"->'originalRow'->>1,'') <> '';
UPDATE "ImportBatch" b SET "eventId" = r."recordId" FROM "ImportedRecord" r
WHERE r."batchId" = b.id AND r.module = 'settings';
CREATE UNIQUE INDEX "active_import_checksum" ON "ImportBatch" (checksum) WHERE status = 'Imported';
CREATE UNIQUE INDEX "derived_budget_category" ON "BudgetCategory" ("eventId", "derivedFrom") WHERE "derivedFrom" IS NOT NULL AND NOT archived;
CREATE INDEX "task_deadline" ON "Task" ("eventId",deadline) WHERE NOT archived;
CREATE INDEX "task_assignee" ON "Task" ("eventId","assignedUserId") WHERE NOT archived;
CREATE INDEX "sponsor_followup" ON "Sponsor" ("eventId","followUp") WHERE NOT archived;
ALTER TABLE "Event" ADD CONSTRAINT "event_dates" CHECK ("endDate" >= "startDate"), ADD CONSTRAINT "event_counts" CHECK ("finalistTeams" >= 0 AND "teamSize" > 0 AND "feePaise" >= 0 AND "contingencyBps" BETWEEN 0 AND 10000);
ALTER TABLE "Department" ADD CONSTRAINT "staffing_nonnegative" CHECK ("plannedSlots" >= 0);
ALTER TABLE "BudgetCategory" ADD CONSTRAINT "budget_nonnegative" CHECK ("projectedPaise" >= 0 AND ("approvedPaise" IS NULL OR "approvedPaise" >= 0));
ALTER TABLE "Expense" ADD CONSTRAINT "expense_positive" CHECK ("amountPaise" > 0), ADD CONSTRAINT "expense_paid_date" CHECK (status <> 'Paid' OR "paymentDate" IS NOT NULL);
ALTER TABLE "InventoryItem" ADD CONSTRAINT "inventory_nonnegative" CHECK (required >= 0 AND "ratePaise" >= 0 AND "unitsPerParticipant" >= 0 AND "extraQuantity" >= 0);
ALTER TABLE "InventoryOrder" ADD CONSTRAINT "order_positive" CHECK (quantity > 0);
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "movement_nonzero" CHECK (quantity <> 0 AND (type = 'Adjustment' OR quantity > 0));
ALTER TABLE "PrizeAward" ADD CONSTRAINT "prizes_nonnegative" CHECK ("optionA" >= 0 AND "optionB" >= 0);
ALTER TABLE "SponsorPayment" ADD CONSTRAINT "payment_direction" CHECK (("amountPaise" > 0 AND "reversesId" IS NULL) OR ("amountPaise" < 0 AND "reversesId" IS NOT NULL));
ALTER TABLE "FundingReceipt" ADD CONSTRAINT "funding_direction" CHECK (("amountPaise" > 0 AND "reversesId" IS NULL) OR ("amountPaise" < 0 AND "reversesId" IS NOT NULL));
ALTER TABLE "Funding" ADD CONSTRAINT "funding_nonnegative" CHECK ("expectedPaise" >= 0 AND "confirmedPaise" >= 0 AND "receivedPaise" >= 0);
