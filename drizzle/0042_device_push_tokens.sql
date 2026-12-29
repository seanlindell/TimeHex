CREATE TYPE "public"."push_platform" AS ENUM('ios', 'android');--> statement-breakpoint
CREATE TYPE "public"."push_token_kind" AS ENUM('live_activity_update', 'live_activity_start');--> statement-breakpoint
CREATE TABLE "device_push_tokens" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "device_push_tokens_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"api_key_id" integer NOT NULL,
	"platform" "push_platform" NOT NULL,
	"kind" "push_token_kind" NOT NULL,
	"token" text NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "device_push_tokens" ADD CONSTRAINT "device_push_tokens_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "device_push_tokens_api_key_id_kind_idx" ON "device_push_tokens" USING btree ("api_key_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "device_push_tokens_token_idx" ON "device_push_tokens" USING btree ("token");