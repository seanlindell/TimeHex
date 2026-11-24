-- Derived rows have no authority: remove every duplicate group and non-finite
-- score (including its children), leaving the next read to rebuild from source.
DELETE FROM day_record_goal_instances WHERE day_record_id IN (
    SELECT id FROM day_records WHERE cached_percentage IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
    OR (user_id, date) IN (SELECT user_id, date FROM day_records GROUP BY user_id, date HAVING count(*) > 1)
);
--> statement-breakpoint
DELETE FROM day_records WHERE cached_percentage IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
OR (user_id, date) IN (SELECT user_id, date FROM day_records GROUP BY user_id, date HAVING count(*) > 1);

--> statement-breakpoint
-- Range selection now follows labels and max-only days use per-goal scoring.
-- Finite old rows can therefore also be stale; evict the remaining derived cache.
DELETE FROM day_record_goal_instances;
--> statement-breakpoint
DELETE FROM day_records;
