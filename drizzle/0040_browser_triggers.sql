CREATE TABLE "browser_triggers" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "browser_triggers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"uuid" uuid NOT NULL,
	"name" varchar(255) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"position" integer NOT NULL,
	"definition" jsonb NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_authorization_codes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "client_authorization_codes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"code" varchar(255) NOT NULL,
	"code_challenge" varchar(255) NOT NULL,
	"client_name" varchar(255) NOT NULL,
	"session_version" integer NOT NULL,
	"expires_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "browser_triggers" ADD CONSTRAINT "browser_triggers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_authorization_codes" ADD CONSTRAINT "client_authorization_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "browser_triggers_user_id_uuid_idx" ON "browser_triggers" USING btree ("user_id","uuid");--> statement-breakpoint
CREATE UNIQUE INDEX "client_authorization_codes_code_idx" ON "client_authorization_codes" USING btree ("code");--> statement-breakpoint
CREATE INDEX "client_authorization_codes_user_id_idx" ON "client_authorization_codes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "client_authorization_codes_expires_at_idx" ON "client_authorization_codes" USING btree ("expires_at");