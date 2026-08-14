-- `time_zones.name` is how the app resolves a zone (`getTimezoneByName`), so
-- duplicates would make the lookup ambiguous and the settings picker repeat
-- itself. This makes that structural rather than something the seed has to be
-- careful about; it runs after 0010, which is why that migration still takes an
-- advisory lock to cover the window before this constraint exists.
--
-- Nothing in the app can create a duplicate, but the old `shared/db/initialize.ts`
-- seeding script could if it was run twice, and a database in that state would
-- otherwise fail this constraint and take the deployment down on boot. So
-- collapse duplicates first: keep the lowest id for each name, repoint the two
-- tables that reference a zone at it, and drop the rest. All three statements
-- affect no rows on a database that has no duplicates.
UPDATE "settings" SET "timezone_id" = "keep"."id"
FROM (SELECT MIN("id") AS "id", "name" FROM "time_zones" GROUP BY "name") AS "keep"
JOIN "time_zones" AS "duplicate"
	ON "duplicate"."name" = "keep"."name" AND "duplicate"."id" <> "keep"."id"
WHERE "settings"."timezone_id" = "duplicate"."id";--> statement-breakpoint
UPDATE "user_timezone_history" SET "timezone_id" = "keep"."id"
FROM (SELECT MIN("id") AS "id", "name" FROM "time_zones" GROUP BY "name") AS "keep"
JOIN "time_zones" AS "duplicate"
	ON "duplicate"."name" = "keep"."name" AND "duplicate"."id" <> "keep"."id"
WHERE "user_timezone_history"."timezone_id" = "duplicate"."id";--> statement-breakpoint
DELETE FROM "time_zones"
WHERE "id" NOT IN (SELECT MIN("id") FROM "time_zones" GROUP BY "name");--> statement-breakpoint
-- Guarded so that two instances booting at once — both applying 0010 and 0011
-- in their own transaction — don't fail the second one on a constraint the
-- first already added.
DO $$ BEGIN
 ALTER TABLE "time_zones" ADD CONSTRAINT "time_zones_name_unique" UNIQUE("name");
EXCEPTION
 WHEN duplicate_table THEN null;
 WHEN duplicate_object THEN null;
END $$;
