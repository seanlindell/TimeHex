CREATE TYPE "public"."subscription_status" AS ENUM('trialing', 'active', 'past_due', 'paused', 'canceled');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "subscription_status" "subscription_status";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "paid_through" bigint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "billing_customer_id" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "billing_subscription_id" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "billing_subscription_created_at" bigint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "subscription_cancels_at" bigint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "subscription_resumes_at" bigint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "subscription_updated_at" bigint;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_billing_subscription_id_idx" ON "users" USING btree ("billing_subscription_id");