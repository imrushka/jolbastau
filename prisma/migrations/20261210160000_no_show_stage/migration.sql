-- The fifth stage is the amoCRM one: the client did not show up for the trial lesson.
UPDATE "LeadStage" SET "name" = 'Пробный не пройден' WHERE "id" = 'stage_trialdone' AND "name" = 'Пробный урок проведён';
