CREATE TYPE "public"."clock_format" AS ENUM('automatic', '12_hour', '24_hour');--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "clock_format" "clock_format" DEFAULT 'automatic' NOT NULL;