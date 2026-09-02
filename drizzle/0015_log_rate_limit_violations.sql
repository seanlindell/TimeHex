CREATE TYPE "public"."rate_limit_key_type" AS ENUM('ip', 'email', 'user');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rate_limit_violations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "rate_limit_violations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"action" varchar(64) NOT NULL,
	"key" varchar(255) NOT NULL,
	"key_type" "rate_limit_key_type" NOT NULL,
	"source_ip" varchar(45),
	"window_start" bigint NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"first_seen_at" bigint NOT NULL,
	"occurred_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "suspended_until" bigint;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rate_limit_violations_action_key_window_idx" ON "rate_limit_violations" USING btree ("action","key","window_start");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rate_limit_violations_occurred_at_idx" ON "rate_limit_violations" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rate_limit_violations_action_key_idx" ON "rate_limit_violations" USING btree ("action","key");