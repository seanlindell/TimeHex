import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { countRows } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createApiKey, createUser } from "../helpers/factories";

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
