-- One running flow per user, enforced by the database instead of by a
-- read-then-write in FlowService. Before the index can be created, any account
-- that the old race already left with several running flows has to be collapsed
-- down to one.
--
-- The survivor is the most recently started flow (ties broken by the highest
-- id, so the choice is the same on every replica and on a re-run). Each of the
-- others is banked as a completed entry ending where the survivor begins,
-- which keeps the time it had already tracked rather than discarding it, and
-- its flow tags move onto that entry. A loser that starts at or after the
-- survivor has no positive-length span to preserve — `time_entries` rows are
-- summed by duration everywhere, so a zero- or negative-length one would
-- corrupt those totals — and is simply dropped.
--
-- The loop is a no-op on every database that has no duplicates, which is all of
-- them except the ones this bug actually hit.
DO $$
DECLARE
	duplicate_flow RECORD;
	banked_entry_id integer;
	affected_user_ids integer[] := '{}';
BEGIN
	FOR duplicate_flow IN
		SELECT
			"loser"."id",
			"loser"."user_id",
			"loser"."time_bucket_id",
			"loser"."description",
			"loser"."start_time",
			"survivor"."start_time" AS "survivor_start_time"
		FROM "time_flows" AS "loser"
		JOIN (
			SELECT DISTINCT ON ("user_id") "id", "user_id", "start_time"
			FROM "time_flows"
			ORDER BY "user_id", "start_time" DESC, "id" DESC
		) AS "survivor"
			ON "survivor"."user_id" = "loser"."user_id"
			AND "survivor"."id" <> "loser"."id"
	LOOP
		IF duplicate_flow."start_time" < duplicate_flow."survivor_start_time" THEN
			INSERT INTO "time_entries" ("user_id", "time_bucket_id", "description", "start_time", "end_time")
			VALUES (
				duplicate_flow."user_id",
				duplicate_flow."time_bucket_id",
				duplicate_flow."description",
				duplicate_flow."start_time",
				duplicate_flow."survivor_start_time"
			)
			RETURNING "id" INTO banked_entry_id;

			INSERT INTO "entry_tags" ("entry_id", "tag_id")
			SELECT banked_entry_id, "tag_id" FROM "flow_tags" WHERE "flow_id" = duplicate_flow."id";

			affected_user_ids := array_append(affected_user_ids, duplicate_flow."user_id");
		END IF;

		DELETE FROM "flow_tags" WHERE "flow_id" = duplicate_flow."id";
		DELETE FROM "time_flows" WHERE "id" = duplicate_flow."id";
	END LOOP;

	-- `day_records` is a derived cache that `DayRecordService.getDayRecord`
	-- only recomputes when a past day's percentage is *missing* — a cached row
	-- is served as-is, including a `0.00` that reads back as the number zero.
	-- The entries banked above land on past days (an abandoned flow can have
	-- been running for weeks), and merely opening the month report writes a
	-- cached row for every past day on screen, so those days would keep
	-- reporting percentages computed before this time existed. Wipe the cache
	-- for the accounts this touched and let it rebuild lazily, the same way
	-- `BucketService.permanentlyDeleteBucket` handles a bulk write whose
	-- affected days it cannot enumerate. Duplicates in the array are harmless.
	IF array_length(affected_user_ids, 1) IS NOT NULL THEN
		DELETE FROM "day_record_goal_instances"
		WHERE "day_record_id" IN (
			SELECT "id" FROM "day_records" WHERE "user_id" = ANY(affected_user_ids)
		);

		DELETE FROM "day_records" WHERE "user_id" = ANY(affected_user_ids);
	END IF;
END $$;--> statement-breakpoint
-- Guarded so two instances booting together — the second replaying a migration
-- set the first has already committed — don't fail on an index that now exists.
CREATE UNIQUE INDEX IF NOT EXISTS "time_flows_user_id_unique" ON "time_flows" USING btree ("user_id");
