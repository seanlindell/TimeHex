-- Entry Day Ownership applies to every report (hackathon 2026-11-30, day-ownership).
-- The long entries alone, so reads of a date range stay bounded on the
-- end_time index and still find an entry spanning the range (LONG_ENTRY_SECONDS).
CREATE INDEX "time_entries_user_id_long_end_time_idx" ON "time_entries" USING btree ("user_id","end_time") WHERE "time_entries"."end_time" - "time_entries"."start_time" > 86400;
--> statement-breakpoint
-- Day records cached before this release scored every entry by its end time,
-- even for accounts set to start_time or split_time. Drop those accounts'
-- cached days so they are recomputed under their setting. Derived data only;
-- absent rows rebuild lazily. end_time accounts' records were already right.
-- Stop old-release instances before migrating: they can repopulate the cache
-- with the old rule.
DELETE FROM day_record_goal_instances
WHERE day_record_id IN (
	SELECT r.id FROM day_records r
	JOIN settings s ON s.user_id = r.user_id
	WHERE s.entry_fill_type IN ('start_time', 'split_time')
);
--> statement-breakpoint
DELETE FROM day_records r
USING settings s
WHERE s.user_id = r.user_id
	AND s.entry_fill_type IN ('start_time', 'split_time');
