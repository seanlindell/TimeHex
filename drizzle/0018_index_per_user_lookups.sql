CREATE INDEX IF NOT EXISTS "api_keys_user_id_idx" ON "api_keys" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dashboard_widgets_user_id_idx" ON "dashboard_widgets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "settings_user_id_idx" ON "settings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tags_user_id_idx" ON "tags" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_buckets_user_id_idx" ON "time_buckets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_goal_buckets_time_goal_id_idx" ON "time_goal_buckets" USING btree ("time_goal_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_goal_overrides_time_goal_id_date_idx" ON "time_goal_overrides" USING btree ("time_goal_id","date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_goal_periods_time_goal_id_idx" ON "time_goal_periods" USING btree ("time_goal_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_goal_ranges_time_goal_id_idx" ON "time_goal_ranges" USING btree ("time_goal_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_goals_user_id_idx" ON "time_goals" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_timezone_history_user_id_changed_at_idx" ON "user_timezone_history" USING btree ("user_id","changed_at");