-- Ids of records imported from amoCRM, so the import can be re-run without duplicates.
ALTER TABLE "Contact" ADD COLUMN "amoId" INTEGER;
ALTER TABLE "Lead" ADD COLUMN "amoId" INTEGER;
ALTER TABLE "LeadEvent" ADD COLUMN "amoId" INTEGER;
ALTER TABLE "LeadTask" ADD COLUMN "amoId" INTEGER;
ALTER TABLE "Message" ADD COLUMN "amoId" TEXT;

CREATE UNIQUE INDEX "Contact_amoId_key" ON "Contact"("amoId");
CREATE UNIQUE INDEX "Lead_amoId_key" ON "Lead"("amoId");
CREATE UNIQUE INDEX "LeadEvent_amoId_key" ON "LeadEvent"("amoId");
CREATE UNIQUE INDEX "LeadTask_amoId_key" ON "LeadTask"("amoId");
CREATE UNIQUE INDEX "Message_amoId_key" ON "Message"("amoId");
