-- One row per pair in three goal tables, enforced by the database rather than
-- by the services:
--
--   time_goal_buckets   (goal, bucket)  a repeated link counted every entry in
--                                       that bucket once per link (COR-2)
--   time_goal_ranges    (goal, type)    `resolveGoalRange` took whichever of two
--                                       ranges for a day type came back first
--   time_goal_overrides (goal, date)    the cached day read joined one goal to
--                                       each override, returning it twice (SQL-3)
--
-- Existing repeats have to go before the unique indexes can be built, or an
-- existing deployment cannot start. Which of two rows the app used to read was
-- never defined (the reads had no ORDER BY), so the rows kept are
-- deterministic defaults:
--
--   - a repeated bucket link: the lowest id (the rows are identical);
--   - two ranges for one day type: the lowest id, the first one written;
--   - two overrides for one day: the highest id, the last one written.
--
-- Only ids and counts are logged: an override's reason is the user's own text
-- and does not belong in server logs. A dropped row's values are in the backup
-- taken before the upgrade.
--
-- Every account whose goals had a repeat loses its cached day records: the
-- cache was computed from the repeated rows, and `day_records` is recomputed
-- only when a day's row is missing.
--
-- The tables are locked first, for the whole migration (it runs in one
-- transaction), so an instance still on the previous release cannot write a
-- new repeat between the clean-up and the index build, which would fail the
-- build and stop this release from starting, or write a cached day computed
-- from repeats after the cache was cleared.
LOCK TABLE "time_goal_buckets", "time_goal_ranges", "time_goal_overrides", "day_records", "day_record_goal_instances"
	IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
DO $$
DECLARE
	"links" bigint;
	"ranges" text;
	"overrides" text;
BEGIN
	SELECT COALESCE(SUM("copies" - 1), 0) INTO "links"
	FROM (
		SELECT COUNT(*) AS "copies" FROM "time_goal_buckets" GROUP BY "time_goal_id", "time_bucket_id"
	) AS "pairs";

	SELECT STRING_AGG("id"::text, ', ' ORDER BY "id") INTO "ranges"
	FROM (
		SELECT "id", ROW_NUMBER() OVER (PARTITION BY "time_goal_id", "time_type" ORDER BY "id") AS "claim_order"
		FROM "time_goal_ranges"
	) AS "ranked"
	WHERE "claim_order" > 1;

	SELECT STRING_AGG("id"::text, ', ' ORDER BY "id") INTO "overrides"
	FROM (
		SELECT "id", ROW_NUMBER() OVER (PARTITION BY "time_goal_id", "date" ORDER BY "id" DESC) AS "claim_order"
		FROM "time_goal_overrides"
	) AS "ranked"
	WHERE "claim_order" > 1;

	IF "links" > 0 THEN
		RAISE WARNING 'Dropping % repeated goal bucket link(s)', "links";
	END IF;
	IF "ranges" IS NOT NULL THEN
		RAISE WARNING 'Dropping goal ranges that repeat a day type, ids: %', "ranges";
	END IF;
	IF "overrides" IS NOT NULL THEN
		RAISE WARNING 'Dropping goal overrides that repeat a day, ids: %', "overrides";
	END IF;
END $$;--> statement-breakpoint
DELETE FROM "day_record_goal_instances"
WHERE "day_record_id" IN (
	SELECT "id" FROM "day_records" WHERE "user_id" IN (
		SELECT "user_id" FROM "time_goals"
		WHERE "id" IN (
			SELECT "time_goal_id" FROM "time_goal_buckets" GROUP BY "time_goal_id", "time_bucket_id" HAVING COUNT(*) > 1
			UNION
			SELECT "time_goal_id" FROM "time_goal_ranges" GROUP BY "time_goal_id", "time_type" HAVING COUNT(*) > 1
			UNION
			SELECT "time_goal_id" FROM "time_goal_overrides" GROUP BY "time_goal_id", "date" HAVING COUNT(*) > 1
		)
	)
);--> statement-breakpoint
DELETE FROM "day_records" WHERE "user_id" IN (
	SELECT "user_id" FROM "time_goals"
	WHERE "id" IN (
		SELECT "time_goal_id" FROM "time_goal_buckets" GROUP BY "time_goal_id", "time_bucket_id" HAVING COUNT(*) > 1
		UNION
		SELECT "time_goal_id" FROM "time_goal_ranges" GROUP BY "time_goal_id", "time_type" HAVING COUNT(*) > 1
		UNION
		SELECT "time_goal_id" FROM "time_goal_overrides" GROUP BY "time_goal_id", "date" HAVING COUNT(*) > 1
	)
);--> statement-breakpoint
DELETE FROM "time_goal_buckets"
WHERE "id" IN (
	SELECT "id" FROM (
		SELECT "id", ROW_NUMBER() OVER (PARTITION BY "time_goal_id", "time_bucket_id" ORDER BY "id") AS "claim_order"
		FROM "time_goal_buckets"
	) AS "ranked"
	WHERE "claim_order" > 1
);--> statement-breakpoint
DELETE FROM "time_goal_ranges"
WHERE "id" IN (
	SELECT "id" FROM (
		SELECT "id", ROW_NUMBER() OVER (PARTITION BY "time_goal_id", "time_type" ORDER BY "id") AS "claim_order"
		FROM "time_goal_ranges"
	) AS "ranked"
	WHERE "claim_order" > 1
);--> statement-breakpoint
DELETE FROM "time_goal_overrides"
WHERE "id" IN (
	SELECT "id" FROM (
		SELECT "id", ROW_NUMBER() OVER (PARTITION BY "time_goal_id", "date" ORDER BY "id" DESC) AS "claim_order"
		FROM "time_goal_overrides"
	) AS "ranked"
	WHERE "claim_order" > 1
);--> statement-breakpoint
DROP INDEX "time_goal_buckets_time_goal_id_idx";--> statement-breakpoint
DROP INDEX "time_goal_ranges_time_goal_id_idx";--> statement-breakpoint
DROP INDEX "time_goal_overrides_time_goal_id_date_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "time_goal_buckets_time_goal_id_time_bucket_id_idx" ON "time_goal_buckets" USING btree ("time_goal_id","time_bucket_id");--> statement-breakpoint
CREATE UNIQUE INDEX "time_goal_ranges_time_goal_id_time_type_idx" ON "time_goal_ranges" USING btree ("time_goal_id","time_type");--> statement-breakpoint
CREATE UNIQUE INDEX "time_goal_overrides_time_goal_id_date_idx" ON "time_goal_overrides" USING btree ("time_goal_id","date");