-- One running flow per account, enforced by the database rather than by the
-- services. Two requests arriving together could both read "no flow running"
-- and both insert one; from then on `getCurrentFlow` served whichever row
-- PostgreSQL returned first and the other was unreachable — it could never be
-- stopped and its time was never banked.
--
-- Those stranded rows have to go before the constraint can be added, or an
-- existing deployment cannot start. Keep the lowest id per account, which is
-- the one the app has been showing, and drop the rest. Their start times are
-- reported first so a lost timer can be reconstructed by hand from the logs.
DO $$
DECLARE
	"stranded" text;
BEGIN
	WITH "ranked" AS (
		SELECT "id", "user_id", "time_bucket_id", "start_time",
			ROW_NUMBER() OVER (PARTITION BY "user_id" ORDER BY "id") AS "claim_order"
		FROM "time_flows"
	)
	SELECT STRING_AGG(
		FORMAT('flow %s (user %s, bucket %s, started %s)', "id", "user_id", "time_bucket_id", "start_time"),
		', ' ORDER BY "id"
	) INTO "stranded"
	FROM "ranked"
	WHERE "claim_order" > 1;

	IF "stranded" IS NOT NULL THEN
		RAISE WARNING 'Dropping unreachable duplicate flows: %', "stranded";
	END IF;
END $$;--> statement-breakpoint
WITH "duplicate_flows" AS (
	SELECT "id", ROW_NUMBER() OVER (PARTITION BY "user_id" ORDER BY "id") AS "claim_order"
	FROM "time_flows"
)
DELETE FROM "flow_tags"
USING "duplicate_flows"
WHERE "flow_tags"."flow_id" = "duplicate_flows"."id"
	AND "duplicate_flows"."claim_order" > 1;--> statement-breakpoint
WITH "duplicate_flows" AS (
	SELECT "id", ROW_NUMBER() OVER (PARTITION BY "user_id" ORDER BY "id") AS "claim_order"
	FROM "time_flows"
)
DELETE FROM "time_flows"
USING "duplicate_flows"
WHERE "time_flows"."id" = "duplicate_flows"."id"
	AND "duplicate_flows"."claim_order" > 1;--> statement-breakpoint
ALTER TABLE "time_flows" ADD CONSTRAINT "time_flows_user_id_unique" UNIQUE("user_id");
