-- #286 (SEC-14): the token tables store the SHA-256 digest of each one-time
-- token (hex, as `hashOneTimeToken` writes it) instead of the token itself.
-- Rewrite the rows already there with the same digest, so links sent before
-- this release keep working until they expire. Tokens are UUIDs, never 64 hex
-- characters, so the guard only skips a row that is already a digest.
UPDATE "password_reset_tokens" SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex') WHERE "token" !~ '^[0-9a-f]{64}$';--> statement-breakpoint
UPDATE "email_verification_tokens" SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex') WHERE "token" !~ '^[0-9a-f]{64}$';--> statement-breakpoint
UPDATE "account_deletion_tokens" SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex') WHERE "token" !~ '^[0-9a-f]{64}$';
