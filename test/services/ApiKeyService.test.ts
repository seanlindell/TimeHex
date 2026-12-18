import { createHash } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ApiKeyService } from "~~/app/utils/server/services/ApiKeyService";
import { CredentialSupersededError } from "~~/app/utils/server/services/interfaces/IApiKeyService";
import { mockApiKeyRepository } from "../helpers/mocks";
import type { IApiKeyRepository } from "~~/app/utils/server/repositories/interfaces/IApiKeyRepository";

const sha256Hex = (value: string) => createHash("sha256").update(value).digest("hex");

describe("ApiKeyService", () => {
	let apiKeyRepository: IApiKeyRepository;
	let service: ApiKeyService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T12:00:00.000Z"));
		apiKeyRepository = mockApiKeyRepository();
		service = new ApiKeyService({ apiKeyRepository });
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	describe("getApiKeys", () => {
		it("maps repository keys to view models", async () => {
			vi.mocked(apiKeyRepository.getApiKeysByUserId).mockResolvedValue([
				{ id: 1, user_id: 7, key_hash: "h1", name: "CI", permission: "read_only", created_at: 1000 },
				{ id: 2, user_id: 7, key_hash: "h2", name: "Script", permission: "edit", created_at: 2000 },
			]);

			const result = await service.getApiKeys(7);

			expect(result).toEqual([
				{ Id: 1, Name: "CI", Permission: "read_only", CreatedAt: 1000 },
				{ Id: 2, Name: "Script", Permission: "edit", CreatedAt: 2000 },
			]);
			expect(apiKeyRepository.getApiKeysByUserId).toHaveBeenCalledTimes(1);
			expect(apiKeyRepository.getApiKeysByUserId).toHaveBeenCalledWith(7);
		});
	});

	describe("createApiKey", () => {
		it("returns null and does not hit the repository when the name is invalid", async () => {
			for (const badName of ["", "   ", "k".repeat(256), "bad\u0000name", 123, { a: 1 }]) {
				expect(await service.createApiKey(7, badName as unknown as string, "edit", 0)).toBeNull();
			}
			expect(apiKeyRepository.createApiKey).not.toHaveBeenCalled();
		});

		it("returns null when the permission is not a known value", async () => {
			// @ts-expect-error testing runtime validation of an invalid permission
			expect(await service.createApiKey(7, "Key", "admin", 0)).toBeNull();
			expect(apiKeyRepository.createApiKey).not.toHaveBeenCalled();
		});

		it("stores only the hash and returns the plaintext key once", async () => {
			vi.spyOn(crypto, "randomUUID").mockReturnValue("fixed-uuid-0000-0000-0000-000000000000");
			vi.mocked(apiKeyRepository.createApiKey).mockResolvedValue(42);

			const result = await service.createApiKey(7, "Key", "edit", 3);

			// The caller gets the plaintext key exactly once...
			expect(result).toEqual({ Id: 42, Key: "fixed-uuid-0000-0000-0000-000000000000" });
			// ...but the repository only ever sees the hash, never the plaintext.
			const expectedHash = sha256Hex("fixed-uuid-0000-0000-0000-000000000000");
			expect(expectedHash).not.toBe("fixed-uuid-0000-0000-0000-000000000000");
			expect(apiKeyRepository.createApiKey).toHaveBeenCalledTimes(1);
			expect(apiKeyRepository.createApiKey).toHaveBeenCalledWith({
				user_id: 7,
				key_hash: expectedHash,
				name: "Key",
				permission: "edit",
				created_at: Date.now(),
			}, 3);
		});

		// #287: a key is made only under the session version the caller's
		// credential was proved under.
		it("throws CredentialSupersededError when the account's version has moved on", async () => {
			vi.mocked(apiKeyRepository.createApiKey).mockResolvedValue(null);

			await expect(service.createApiKey(7, "Key", "edit", 0)).rejects.toBeInstanceOf(CredentialSupersededError);
		});
	});

	describe("authenticateApiKey", () => {
		it("returns null and does not hit the repository when the key is empty", async () => {
			expect(await service.authenticateApiKey("")).toBeNull();
			expect(apiKeyRepository.getApiKeyAuthByKeyHash).not.toHaveBeenCalled();
		});

		it("looks up by the hash of the raw key and returns the resolved identity", async () => {
			const auth = { id: 7, name: "Sam", email: "s@example.com", emailVerified: true, permission: "edit" as const };
			vi.mocked(apiKeyRepository.getApiKeyAuthByKeyHash).mockResolvedValue(auth);

			const result = await service.authenticateApiKey("raw-secret-key");

			expect(result).toBe(auth);
			expect(apiKeyRepository.getApiKeyAuthByKeyHash).toHaveBeenCalledTimes(1);
			expect(apiKeyRepository.getApiKeyAuthByKeyHash).toHaveBeenCalledWith(sha256Hex("raw-secret-key"));
		});

		it("returns null when no key matches the hash", async () => {
			vi.mocked(apiKeyRepository.getApiKeyAuthByKeyHash).mockResolvedValue(null);

			expect(await service.authenticateApiKey("unknown")).toBeNull();
			expect(apiKeyRepository.getApiKeyAuthByKeyHash).toHaveBeenCalledWith(sha256Hex("unknown"));
		});
	});

	describe("deleteApiKey", () => {
		it("returns false and does not hit the repository for invalid ids", async () => {
			for (const badId of [0, -1, 1.5, Number.NaN, 2_147_483_648]) {
				expect(await service.deleteApiKey(7, badId)).toBe(false);
			}
			expect(apiKeyRepository.deleteApiKey).not.toHaveBeenCalled();
		});

		it("delegates to the repository and returns its result", async () => {
			vi.mocked(apiKeyRepository.deleteApiKey).mockResolvedValue(true);

			const result = await service.deleteApiKey(7, 5);

			expect(result).toBe(true);
			expect(apiKeyRepository.deleteApiKey).toHaveBeenCalledTimes(1);
			expect(apiKeyRepository.deleteApiKey).toHaveBeenCalledWith(5, 7);
		});
	});
});
