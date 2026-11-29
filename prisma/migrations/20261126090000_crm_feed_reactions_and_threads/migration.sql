-- CreateEnum
CREATE TYPE "CrmFeedItemType" AS ENUM ('ACTIVITY', 'COMMENT', 'DOCUMENT', 'VISIT', 'TASK', 'RECORD');

-- CreateEnum
CREATE TYPE "CrmReactionKind" AS ENUM ('LIKE', 'LOVE', 'DONE', 'SEEN', 'IDEA');

-- AlterTable
ALTER TABLE "CrmComment" ADD COLUMN     "anchorId" TEXT,
ADD COLUMN     "anchorType" "CrmFeedItemType";

-- CreateTable
CREATE TABLE "CrmReaction" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "CrmReactionKind" NOT NULL,
    "subjectType" "CrmFieldEntity" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "itemType" "CrmFeedItemType" NOT NULL,
    "itemId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmReaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrmReaction_companyId_subjectType_subjectId_idx" ON "CrmReaction"("companyId", "subjectType", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "CrmReaction_itemType_itemId_userId_kind_key" ON "CrmReaction"("itemType", "itemId", "userId", "kind");

-- CreateIndex
CREATE INDEX "CrmComment_companyId_anchorType_anchorId_idx" ON "CrmComment"("companyId", "anchorType", "anchorId");

-- AddForeignKey
ALTER TABLE "CrmReaction" ADD CONSTRAINT "CrmReaction_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmReaction" ADD CONSTRAINT "CrmReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row security, as on CrmComment: every login as before, Vane's and Explore's readers in their own workspace.
ALTER TABLE "CrmReaction" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "app_all" ON "CrmReaction" AS PERMISSIVE FOR ALL TO PUBLIC USING (true) WITH CHECK (true);
CREATE POLICY "vane_workspace" ON "CrmReaction" AS RESTRICTIVE FOR SELECT TO vane_reader USING ("companyId" = (SELECT s."companyId" FROM "VaneReaderScope" s WHERE s."pid" = pg_backend_pid()));
CREATE POLICY "explore_workspace" ON "CrmReaction" AS RESTRICTIVE FOR SELECT TO explore_reader USING ('CrmReaction' = ANY (COALESCE((SELECT s."tables" FROM "ExploreReaderScope" s WHERE s."pid" = pg_backend_pid()), ARRAY[]::text[])) AND "companyId" = (SELECT s."companyId" FROM "ExploreReaderScope" s WHERE s."pid" = pg_backend_pid()));
