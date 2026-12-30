import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientAuthorizationService, s256Challenge } from "~~/app/utils/server/services/ClientAuthorizationService";
import { CLIENT_AUTHORIZATION_CODE_LIFETIME_MS } from "~~/app/utils/server/services/interfaces/IClientAuthorizationService";
import { CredentialSupersededError, type IApiKeyService } from "~~/app/utils/server/services/interfaces/IApiKeyService";
import { mockClientAuthorizationCodeRepository, mockTransactionManager, mockUserRepository } from "../helpers/mocks";
import type { IClientAuthorizationCodeRepository } from "~~/app/utils/server/repositories/interfaces/IClientAuthorizationCodeRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { ClientAuthorizationCode } from "~~/shared/types/repository/ClientAuthorizationCode";

const USER = 7;
const NOW = 1_800_000_000_000;
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
// RFC 7636 appendix B.
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const CODE = "Sp1lRWz4qY3o6E1cJb9mZ3g7Wn0v2xK5tL8aQ4uH6dF";

function stored(overrides: Partial<ClientAuthorizationCode> = {}): ClientAuthorizationCode {
	return {
		id: 1,
		user_id: USER,
		code: "digest",
		code_challenge: CHALLENGE,
		client_name: "Firefox on Mac",
		session_version: 3,
		expires_at: NOW + 60_000,
		...overrides,
	};
}

describe("s256Challenge", () => {
	it("matches the RFC 7636 example", () => {
		expect(s256Challenge(VERIFIER)).toBe(CHALLENGE);
	});
});

describe("ClientAuthorizationService", () => {
	let codes: IClientAuthorizationCodeRepository;
	let users: IUserRepository;
	let apiKeyService: IApiKeyService;
	let service: ClientAuthorizationService;

	beforeEach(() => {
		vi.useFakeTimers({ now: NOW });
		codes = mockClientAuthorizationCodeRepository();
		users = mockUserRepository();
		apiKeyService = {
			getApiKeys: vi.fn(),
			createApiKey: vi.fn(async () => ({ Id: 12, Key: "th_key" })),
			deleteApiKey: vi.fn(),
		} as unknown as IApiKeyService;
		service = new ClientAuthorizationService({
			clientAuthorizationCodeRepository: codes,
			userRepository: users,
			apiKeyService,
			transactionManager: mockTransactionManager(),
		});
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("authorizeClient", () => {
		it("stores a fresh code bound to the challenge and the session version", async () => {
			const result = await service.authorizeClient(USER, 3, CHALLENGE, "  Firefox on Mac ");

			expect(result.Success).toBe(true);
			const code = result.Authorization!.Code;
			expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
			expect(result.Authorization!.ExpiresAt).toBe(NOW + CLIENT_AUTHORIZATION_CODE_LIFETIME_MS);
			expect(codes.insertCode).toHaveBeenCalledWith({
				user_id: USER,
				code,
				code_challenge: CHALLENGE,
				client_name: "Firefox on Mac",
				session_version: 3,
				expires_at: NOW + CLIENT_AUTHORIZATION_CODE_LIFETIME_MS,
			});
			expect(codes.deleteExpiredCodes).toHaveBeenCalledWith(NOW);
			// Account deletion's lock comes first, so no code lands behind it.
			expect(vi.mocked(users.lockUserAuthTokens).mock.invocationCallOrder[0])
				.toBeLessThan(vi.mocked(codes.insertCode).mock.invocationCallOrder[0]!);
		});

		it("hands out a different code every time", async () => {
			const first = await service.authorizeClient(USER, 3, CHALLENGE, "Chrome");
			const second = await service.authorizeClient(USER, 3, CHALLENGE, "Chrome");

			expect(first.Authorization!.Code).not.toBe(second.Authorization!.Code);
		});

		it.each([
			["a plain challenge", VERIFIER + "x", "Chrome"],
			["a short challenge", CHALLENGE.slice(1), "Chrome"],
			["a padded challenge", CHALLENGE.slice(1) + "=", "Chrome"],
			["a missing challenge", undefined, "Chrome"],
			["an empty client name", CHALLENGE, "  "],
			["a long client name", CHALLENGE, "x".repeat(256)],
		])("refuses %s", async (_, challenge, name) => {
			const result = await service.authorizeClient(USER, 3, challenge, name);

			expect(result).toEqual({ Success: false, Message: expect.any(String), Authorization: null });
			expect(codes.insertCode).not.toHaveBeenCalled();
		});
	});

	describe("exchangeCode", () => {
		it("turns a code and its verifier into an edit key named after the client", async () => {
			vi.mocked(codes.consumeCode).mockResolvedValue(stored());

			const result = await service.exchangeCode(CODE, VERIFIER);

			expect(result).toEqual({ Success: true, Message: "Client connected", Key: { Id: 12, Key: "th_key" } });
			expect(codes.consumeCode).toHaveBeenCalledWith(CODE);
			expect(apiKeyService.createApiKey).toHaveBeenCalledWith(USER, "Firefox on Mac", "edit", 3);
		});

		it("spends the code even when the verifier is wrong", async () => {
			vi.mocked(codes.consumeCode).mockResolvedValue(stored());

			const result = await service.exchangeCode(CODE, "x".repeat(43));

			expect(result.Success).toBe(false);
			expect(codes.consumeCode).toHaveBeenCalledWith(CODE);
			expect(apiKeyService.createApiKey).not.toHaveBeenCalled();
		});

		it("refuses an expired code", async () => {
			vi.mocked(codes.consumeCode).mockResolvedValue(stored({ expires_at: NOW }));

			const result = await service.exchangeCode(CODE, VERIFIER);

			expect(result.Success).toBe(false);
			expect(apiKeyService.createApiKey).not.toHaveBeenCalled();
		});

		it("refuses a code that was already used or never existed", async () => {
			vi.mocked(codes.consumeCode).mockResolvedValue(null);

			const result = await service.exchangeCode(CODE, VERIFIER);
			expect(result.Success).toBe(false);
			expect(result.Message).toContain("app or extension");
		});

		it.each([
			["a short code", CODE.slice(1), VERIFIER],
			["a code with other characters", CODE.slice(1) + "/", VERIFIER],
			["a short verifier", CODE, VERIFIER.slice(1)],
			["a verifier with other characters", CODE, VERIFIER.slice(1) + "+"],
			["missing values", undefined, undefined],
		])("refuses %s without spending anything", async (_, code, verifier) => {
			const result = await service.exchangeCode(code, verifier);

			expect(result).toEqual({ Success: false, Message: expect.any(String), Key: null });
			expect(codes.consumeCode).not.toHaveBeenCalled();
		});

		it("refuses when the account's sign-ins ended after the approval", async () => {
			vi.mocked(codes.consumeCode).mockResolvedValue(stored());
			vi.mocked(apiKeyService.createApiKey).mockRejectedValue(new CredentialSupersededError());

			const result = await service.exchangeCode(CODE, VERIFIER);

			expect(result).toEqual({ Success: false, Message: expect.any(String), Key: null });
		});

		it("lets other failures through", async () => {
			vi.mocked(codes.consumeCode).mockResolvedValue(stored());
			vi.mocked(apiKeyService.createApiKey).mockRejectedValue(new Error("connection lost"));

			await expect(service.exchangeCode(CODE, VERIFIER)).rejects.toThrow("connection lost");
		});
	});
});
