CREATE INDEX IF NOT EXISTS "day_record_goal_instances_day_record_id_idx" ON "day_record_goal_instances" USING btree ("day_record_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "day_records_user_id_date_idx" ON "day_records" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "entry_tags_entry_id_idx" ON "entry_tags" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "entry_tags_tag_id_idx" ON "entry_tags" USING btree ("tag_id");