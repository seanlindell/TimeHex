-- Add the new tag "code" column. Existing rows are backfilled with the first
-- three characters of the tag name, capitalized (confirmed unique and valid per
-- user), before the column is made NOT NULL to match buckets/goals.
ALTER TABLE "tags" ADD COLUMN "code" varchar(255);
--> statement-breakpoint
UPDATE "tags" SET "code" = UPPER(LEFT("name", 3));
--> statement-breakpoint
ALTER TABLE "tags" ALTER COLUMN "code" SET NOT NULL;
