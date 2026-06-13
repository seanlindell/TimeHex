import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ApiKeyService } from "~~/app/utils/server/services/ApiKeyService";
import { mockApiKeyRepository } from "../helpers/mocks";
import type { IApiKeyRepository } from "~~/app/utils/server/repositories/interfaces/IApiKeyRepository";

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
				{ id: 1, user_id: 7, key: "k1", name: "CI", permission: "read_only", created_at: 1000 },
				{ id: 2, user_id: 7, key: "k2", name: "Script", permission: "edit", created_at: 2000 },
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
		it("returns null and does not hit the repository when the name is empty", async () => {
			expect(await service.createApiKey(7, "", "edit")).toBeNull();
			expect(apiKeyRepository.createApiKey).not.toHaveBeenCalled();
		});

		it("returns null when the permission is not a known value", async () => {
			// @ts-expect-error testing runtime validation of an invalid permission
			expect(await service.createApiKey(7, "Key", "admin")).toBeNull();
			expect(apiKeyRepository.createApiKey).not.toHaveBeenCalled();
		});

		it("creates the key and returns its id plus the generated key value", async () => {
			vi.spyOn(crypto, "randomUUID").mockReturnValue("fixed-uuid-0000-0000-0000-000000000000");
			vi.mocked(apiKeyRepository.createApiKey).mockResolvedValue(42);

			const result = await service.createApiKey(7, "Key", "edit");

			expect(result).toEqual({ Id: 42, Key: "fixed-uuid-0000-0000-0000-000000000000" });
			expect(apiKeyRepository.createApiKey).toHaveBeenCalledTimes(1);
			expect(apiKeyRepository.createApiKey).toHaveBeenCalledWith({
				user_id: 7,
				key: "fixed-uuid-0000-0000-0000-000000000000",
				name: "Key",
				permission: "edit",
				created_at: Date.now(),
			});
		});
	});

	describe("deleteApiKey", () => {
		it("returns false and does not hit the repository when the id is falsy", async () => {
			expect(await service.deleteApiKey(7, 0)).toBe(false);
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
