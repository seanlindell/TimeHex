CREATE TABLE "import_rows" (
	"user_id" integer NOT NULL,
	"fingerprint" varchar(64) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "import_rows_user_fingerprint_idx" ON "import_rows" USING btree ("user_id","fingerprint");