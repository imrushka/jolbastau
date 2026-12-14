-- Groups are named by the system: «Группа N», N growing by one and never reused.
ALTER TABLE "Group" ADD COLUMN "number" SERIAL NOT NULL;

-- Existing groups get their numbers in the order they were created.
WITH o AS (SELECT id, row_number() OVER (ORDER BY "createdAt", id) AS n FROM "Group")
UPDATE "Group" g SET "number" = o.n FROM o WHERE o.id = g.id;
SELECT setval(pg_get_serial_sequence('"Group"', 'number'), COALESCE((SELECT max("number") FROM "Group"), 0) + 1, false);
CREATE UNIQUE INDEX "Group_number_key" ON "Group"("number");

UPDATE "Group" SET "name" = 'Группа ' || "number";
