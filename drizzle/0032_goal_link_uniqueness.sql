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
-- existing deployment cannot start. What is kept:
--
--   - a repeated bucket link: one of the identical rows (the lowest id);
--   - two ranges for one day type: the lowest id, the one `resolveGoalRange`
--     has normally been reading, since rows come back in insertion order
--     unless they were updated;
--   - two overrides for one day: the highest id, the latest save, which is the
--     one the fresh day report and Goal Progress have been showing (both keep
--     the last row per goal).
--
-- Dropped ranges and overrides are reported first, so they can be restored by
-- hand from the logs; dropped bucket links carried nothing but the pair.
--
-- Every account whose goals had a repeat loses its cached day records: the
-- cache was computed from the repeated rows, and `day_records` is recomputed
-- only when a day's row is missing.
DO $$
DECLARE
	"dropped" text;
BEGIN
	WITH "ranked" AS (
		SELECT *, ROW_NUMBER() OVER (PARTITION BY "time_goal_id", "time_type" ORDER BY "id") AS "claim_order"
		FROM "time_goal_ranges"
	)
	SELECT STRING_AGG(
		FORMAT('range %s (goal %s, %s, minimum %s, maximum %s)', "id", "time_goal_id", "time_type",
			COALESCE("minimum"::text, 'none'), COALESCE("maximum"::text, 'none')),
		', ' ORDER BY "id"
	) INTO "dropped"
	FROM "ranked"
	WHERE "claim_order" > 1;

	IF "dropped" IS NOT NULL THEN
		RAISE WARNING 'Dropping goal ranges that repeat a day type: %', "dropped";
	END IF;

	WITH "ranked" AS (
		SELECT *, ROW_NUMBER() OVER (PARTITION BY "time_goal_id", "date" ORDER BY "id" DESC) AS "claim_order"
		FROM "time_goal_overrides"
	)
	SELECT STRING_AGG(
		FORMAT('override %s (goal %s, %s, minimum %s, maximum %s, reason %L)', "id", "time_goal_id", "date",
			COALESCE("minimum"::text, 'none'), COALESCE("maximum"::text, 'none'), "reason"),
		', ' ORDER BY "id"
	) INTO "dropped"
	FROM "ranked"
	WHERE "claim_order" > 1;

	IF "dropped" IS NOT NULL THEN
		RAISE WARNING 'Dropping goal overrides that repeat a day: %', "dropped";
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