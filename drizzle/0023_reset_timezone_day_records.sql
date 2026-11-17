-- These percentages were derived with UTC-based timezone-history lookups.
-- Missing cache rows recompute lazily; a stored zero would hide the correction.
DELETE FROM day_record_goal_instances;
--> statement-breakpoint
DELETE FROM day_records;
