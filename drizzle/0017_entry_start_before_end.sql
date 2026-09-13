-- A finished entry always occupies time. Every duration in the app is
-- `end_time - start_time`, so a row where that is zero or negative quietly
-- subtracts from bucket totals, goal percentages and the cached day
-- percentages wherever it is summed, and nothing surfaces it as wrong.
--
-- The services enforce this on create, edit and split, and on every flow
-- transition; this constraint is the backstop for the paths that predate those
-- checks. Existing violations have to be dealt with first, or a deployment
-- carrying one cannot start.
--
-- Reversed rows keep their tracked stretch of time and are simply turned the
-- right way round. Zero-length rows hold no time to preserve, so they go, along
-- with their tag links. Both are reported first, so what changed can be
-- reconstructed from the deploy log.
--
-- Repairing a row changes its duration, and `day_records` caches the
-- percentages derived from it. That cache is only recomputed when a day's
-- percentage is *missing*, so a stored number would otherwise keep reporting
-- the broken duration for good. The affected accounts' cached days are dropped
-- first, while the violations are still identifiable; an empty cache is
-- correct and refills itself on the next read.
DO $$
DECLARE
	"reversed" text;
	"empty" text;
BEGIN
	SELECT STRING_AGG(
		FORMAT('entry %s (user %s, %s..%s)', "id", "user_id", "start_time", "end_time"),
		', ' ORDER BY "id"
	) INTO "reversed"
	FROM "time_entries"
	WHERE "start_time" > "end_time";

	IF "reversed" IS NOT NULL THEN
		RAISE WARNING 'Reversing backwards time entries: %', "reversed";
	END IF;

	SELECT STRING_AGG(
		FORMAT('entry %s (user %s, at %s)', "id", "user_id", "start_time"),
		', ' ORDER BY "id"
	) INTO "empty"
	FROM "time_entries"
	WHERE "start_time" = "end_time";

	IF "empty" IS NOT NULL THEN
		RAISE WARNING 'Deleting zero-length time entries: %', "empty";
	END IF;
END $$;--> statement-breakpoint
DELETE FROM "day_record_goal_instances"
USING "day_records"
WHERE "day_record_goal_instances"."day_record_id" = "day_records"."id"
	AND "day_records"."user_id" IN (
		SELECT DISTINCT "user_id" FROM "time_entries" WHERE "start_time" >= "end_time"
	);--> statement-breakpoint
DELETE FROM "day_records"
WHERE "user_id" IN (
	SELECT DISTINCT "user_id" FROM "time_entries" WHERE "start_time" >= "end_time"
);--> statement-breakpoint
UPDATE "time_entries"
SET "start_time" = "end_time", "end_time" = "start_time"
WHERE "start_time" > "end_time";--> statement-breakpoint
DELETE FROM "entry_tags"
USING "time_entries"
WHERE "entry_tags"."entry_id" = "time_entries"."id"
	AND "time_entries"."start_time" = "time_entries"."end_time";--> statement-breakpoint
DELETE FROM "time_entries"
WHERE "start_time" = "end_time";--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_start_before_end" CHECK ("time_entries"."start_time" < "time_entries"."end_time");
