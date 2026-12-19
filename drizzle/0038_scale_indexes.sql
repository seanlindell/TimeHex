CREATE INDEX "account_deletion_tokens_token_idx" ON "account_deletion_tokens" USING btree ("token");--> statement-breakpoint
CREATE INDEX "account_deletion_tokens_user_id_idx" ON "account_deletion_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "day_record_goal_instances_time_goal_id_idx" ON "day_record_goal_instances" USING btree ("time_goal_id");--> statement-breakpoint
CREATE INDEX "email_verification_tokens_token_idx" ON "email_verification_tokens" USING btree ("token");--> statement-breakpoint
CREATE INDEX "email_verification_tokens_user_id_idx" ON "email_verification_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "email_verification_tokens_expires_at_idx" ON "email_verification_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "flow_tags_flow_id_idx" ON "flow_tags" USING btree ("flow_id");--> statement-breakpoint
CREATE INDEX "flow_tags_tag_id_idx" ON "flow_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_token_idx" ON "password_reset_tokens" USING btree ("token");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_expires_at_idx" ON "password_reset_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "time_entries_user_id_start_time_id_idx" ON "time_entries" USING btree ("user_id","start_time","id");--> statement-breakpoint
CREATE INDEX "time_entries_user_id_time_bucket_id_idx" ON "time_entries" USING btree ("user_id","time_bucket_id");--> statement-breakpoint
CREATE INDEX "time_goal_buckets_time_bucket_id_idx" ON "time_goal_buckets" USING btree ("time_bucket_id");