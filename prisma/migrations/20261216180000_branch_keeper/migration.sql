-- Who looks after a branch's deals when the sale has no sales manager (a client who walked in).
ALTER TABLE "Branch" ADD COLUMN "keeperId" TEXT;
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_keeperId_fkey" FOREIGN KEY ("keeperId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
