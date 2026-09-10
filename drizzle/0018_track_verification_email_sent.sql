-- Epoch ms a verification email was last sent to the account's current
-- address, or null when none is outstanding. This is the clock the
-- stale-unverified-account sweep runs on.
--
-- It starts at the send rather than at signup so the window always measures
-- time the user actually had to act on a message they were given. Null means
-- "never purgeable", which is what protects an account whose verification mail
-- failed to send, one created while the instance had no email provider, and one
-- that has just changed to an address nothing has been sent to yet.
--
-- Rows that predate the column are deliberately left null rather than
-- backfilled. There is no record of when — or whether — any of them was sent a
-- verification email: the tokens are deleted once used or expired. Stamping
-- them would invent that record, and on an instance that ran without
-- RESEND_API_KEY it would invent it for accounts that never could have
-- verified, so enabling email later would delete the entire user table a week
-- afterwards. Existing accounts become purgeable the normal way, by being sent
-- a verification email (signup, or the resend button in settings).
ALTER TABLE "users" ADD COLUMN "verification_email_sent_at" bigint;--> statement-breakpoint
-- Exactly the rows the daily sweep asks for, in the order it asks for them, so
-- the scan is an index walk of the purge candidates rather than a sequential
-- scan and sort of every account. Partial, so it costs nothing for the verified
-- majority and stays tiny however large `users` grows.
CREATE INDEX IF NOT EXISTS "users_purgeable_verification_email_sent_at_idx" ON "users" USING btree ("verification_email_sent_at") WHERE "users"."email_verified" = false AND "users"."google_id" IS NULL AND "users"."apple_id" IS NULL AND "users"."verification_email_sent_at" IS NOT NULL;--> statement-breakpoint
-- A verified account has nothing outstanding, so it can never carry a
-- timestamp. That is what makes it impossible for the sweep to pick one up,
-- and it is the database's rule rather than something the queries remember.
ALTER TABLE "users" ADD CONSTRAINT "users_no_verification_email_when_verified" CHECK (NOT ("users"."email_verified" AND "users"."verification_email_sent_at" IS NOT NULL));
