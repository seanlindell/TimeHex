CREATE TABLE "apple_refresh_tokens" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "apple_refresh_tokens_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"client_id" varchar(255) NOT NULL,
	"sealed_token" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "apple_refresh_tokens" ADD CONSTRAINT "apple_refresh_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "apple_refresh_tokens_user_id_client_id_idx" ON "apple_refresh_tokens" USING btree ("user_id","client_id");