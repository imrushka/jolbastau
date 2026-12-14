-- An order priced by hand: a purchase made under an older price list that the system no longer has.
ALTER TABLE "Sale" ADD COLUMN "manualPrice" BOOLEAN NOT NULL DEFAULT false;
