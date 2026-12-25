-- Derived rows have no authority: defensively remove any duplicate or
-- non-finite rows before enforcing the uniqueness and finiteness constraints,
-- in case a database was staged at 0024 and received rows before 0025 ran.
DELETE FROM day_record_goal_instances WHERE day_record_id IN (
    SELECT id FROM day_records WHERE cached_percentage IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
    OR (user_id, date) IN (SELECT user_id, date FROM day_records GROUP BY user_id, date HAVING count(*) > 1)
);--> statement-breakpoint
DELETE FROM day_records WHERE cached_percentage IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
OR (user_id, date) IN (SELECT user_id, date FROM day_records GROUP BY user_id, date HAVING count(*) > 1);--> statement-breakpoint
DROP INDEX "day_records_user_id_date_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "day_records_user_id_date_idx" ON "day_records" USING btree ("user_id","date");--> statement-breakpoint
ALTER TABLE "day_records" ADD CONSTRAINT "day_records_percentage_finite" CHECK ("day_records"."cached_percentage" NOT IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric));