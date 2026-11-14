ALTER TABLE "users" ADD COLUMN "complimentary_since" bigint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "complimentary_until" bigint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "complimentary_reason" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_complimentary_consistent" CHECK (("users"."complimentary_since" IS NULL AND "users"."complimentary_until" IS NULL AND "users"."complimentary_reason" IS NULL)
		OR ("users"."complimentary_since" IS NOT NULL AND "users"."complimentary_reason" IS NOT NULL
			AND ("users"."complimentary_until" IS NULL OR "users"."complimentary_until" > "users"."complimentary_since")));