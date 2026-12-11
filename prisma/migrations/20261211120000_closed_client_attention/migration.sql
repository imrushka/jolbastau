-- A client whose deals are all closed has written: their card is shown in «Неразобранное» until answered or dismissed.
ALTER TABLE "Contact" ADD COLUMN "attentionAt" TIMESTAMP(3);
CREATE INDEX "Contact_attentionAt_idx" ON "Contact"("attentionAt");
