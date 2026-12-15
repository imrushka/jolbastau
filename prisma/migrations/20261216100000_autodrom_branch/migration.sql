-- «Автодром»: a branch that sells driving only. Like an online branch it holds orders and a price list, without rooms, groups or a schedule of its own.
ALTER TABLE "Branch" ADD COLUMN "autodrom" BOOLEAN NOT NULL DEFAULT false;
