-- The old linking flow could attach one provider identity to multiple rows.
-- Keep the oldest association and clear later ambiguous links so adding the
-- constraints cannot prevent an existing deployment from starting.
DO $$
DECLARE
	"google_user_ids" text;
	"apple_user_ids" text;
BEGIN
	WITH "ranked" AS (
		SELECT "id", ROW_NUMBER() OVER (PARTITION BY "google_id" ORDER BY "id") AS "claim_order"
		FROM "users"
		WHERE "google_id" IS NOT NULL
	)
	SELECT STRING_AGG("id"::text, ', ' ORDER BY "id") INTO "google_user_ids"
	FROM "ranked"
	WHERE "claim_order" > 1;

	WITH "ranked" AS (
		SELECT "id", ROW_NUMBER() OVER (PARTITION BY "apple_id" ORDER BY "id") AS "claim_order"
		FROM "users"
		WHERE "apple_id" IS NOT NULL
	)
	SELECT STRING_AGG("id"::text, ', ' ORDER BY "id") INTO "apple_user_ids"
	FROM "ranked"
	WHERE "claim_order" > 1;

	IF "google_user_ids" IS NOT NULL THEN
		RAISE WARNING 'Clearing duplicate Google identities from user ids: %', "google_user_ids";
	END IF;
	IF "apple_user_ids" IS NOT NULL THEN
		RAISE WARNING 'Clearing duplicate Apple identities from user ids: %', "apple_user_ids";
	END IF;
END $$;--> statement-breakpoint
WITH "duplicate_google_ids" AS (
	SELECT "id", ROW_NUMBER() OVER (PARTITION BY "google_id" ORDER BY "id") AS "claim_order"
	FROM "users"
	WHERE "google_id" IS NOT NULL
)
UPDATE "users"
SET "google_id" = NULL
FROM "duplicate_google_ids"
WHERE "users"."id" = "duplicate_google_ids"."id"
	AND "duplicate_google_ids"."claim_order" > 1;--> statement-breakpoint
WITH "duplicate_apple_ids" AS (
	SELECT "id", ROW_NUMBER() OVER (PARTITION BY "apple_id" ORDER BY "id") AS "claim_order"
	FROM "users"
	WHERE "apple_id" IS NOT NULL
)
UPDATE "users"
SET "apple_id" = NULL
FROM "duplicate_apple_ids"
WHERE "users"."id" = "duplicate_apple_ids"."id"
	AND "duplicate_apple_ids"."claim_order" > 1;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_google_id_unique" UNIQUE("google_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_apple_id_unique" UNIQUE("apple_id");
