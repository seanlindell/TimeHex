-- Backfill only accounts without history. Already-lost prior zones cannot be recovered.
INSERT INTO user_timezone_history (user_id, timezone_id, changed_at, changed_by)
SELECT s.user_id, s.timezone_id, 0, 'baseline'
FROM settings s
WHERE NOT EXISTS (SELECT 1 FROM user_timezone_history h WHERE h.user_id = s.user_id);
--> statement-breakpoint
-- Stop old-release instances before migration: they can repopulate obsolete cache.
-- Derived data only; absent rows rebuild lazily.
TRUNCATE day_record_goal_instances, day_records;
