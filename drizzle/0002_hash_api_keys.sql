-- Stop storing API keys in plaintext (issue #12).
-- Rename the column, then replace each stored plaintext key with its SHA-256
-- hash (hex). Postgres' built-in sha256() over the UTF-8 bytes matches what the
-- app computes with createHash("sha256").update(key).digest("hex"), so existing
-- keys keep working — only the hash is ever stored from now on.
ALTER TABLE "api_keys" RENAME COLUMN "key" TO "key_hash";--> statement-breakpoint
ALTER TABLE "api_keys" RENAME CONSTRAINT "api_keys_key_unique" TO "api_keys_key_hash_unique";--> statement-breakpoint
UPDATE "api_keys" SET "key_hash" = encode(sha256(convert_to("key_hash", 'UTF8')), 'hex');
