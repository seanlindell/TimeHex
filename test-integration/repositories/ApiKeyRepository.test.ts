import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createApiKey, createBucket, createUser } from "../helpers/factories";
import isIsoDate from "~~/shared/utils/isIsoDate";

describe("ApiKeyRepository.deleteApiKey (#282, API-16)", () => {
	it("returns true when deleting an owned key and false when missing or owned by another user", async () => {
		const owner = await createUser();
		const stranger = await createUser();
		const keyId = await createApiKey(owner.id, { name: "Laptop" });

		const apiKeyService = resolve("apiKeyService");

		// Missing key reports false.
		expect(await apiKeyService.deleteApiKey(owner.id, 999_999)).toBe(false);

		// Another user's key reports false and leaves it intact.
		expect(await apiKeyService.deleteApiKey(stranger.id, keyId)).toBe(false);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM api_keys WHERE id = ${keyId}`)).toBe(1);

		// Deleting the owned key succeeds once, then reports false on retry.
		expect(await apiKeyService.deleteApiKey(owner.id, keyId)).toBe(true);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM api_keys WHERE id = ${keyId}`)).toBe(0);
		expect(await apiKeyService.deleteApiKey(owner.id, keyId)).toBe(false);
	});
});

describe("PostgreSQL date and parameter-limit guards (#282)", () => {
	it("confirms PostgreSQL rejects year 0000 dates and isIsoDate refuses them beforehand", async () => {
		await expect(query(sql`SELECT '0000-01-01'::date`)).rejects.toThrow();
		expect(isIsoDate("0000-01-01")).toBe(false);
		expect(isIsoDate("0001-01-01")).toBe(true);
	});

	it("refuses oversized newTags arrays before PostgreSQL bind-parameter limits are hit", async () => {
		const user = await createUser();
		const bucketId = await createBucket(user.id);
		const now = Math.floor(Date.now() / 1000);
		const oversizedTags = Array.from({ length: 70_000 }, (_, i) => i + 1);

		const entryId = await resolve("entryService").createEntry(user.id, {
			timeBucketId: bucketId,
			startTime: now - 3600,
			endTime: now - 60,
			description: "too many tags",
			newTags: oversizedTags,
		});

		expect(entryId).toBeNull();
	});
});
