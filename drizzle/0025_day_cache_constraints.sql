DROP INDEX "day_records_user_id_date_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "day_records_user_id_date_idx" ON "day_records" USING btree ("user_id","date");--> statement-breakpoint
ALTER TABLE "day_records" ADD CONSTRAINT "day_records_percentage_finite" CHECK ("day_records"."cached_percentage" NOT IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric));