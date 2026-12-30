import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { AppleTokenService } from "~~/app/utils/server/services/AppleTokenService";
import { openSecret, sealSecret } from "~~/app/utils/server/sealedSecret";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";
import { mockAppleRefreshTokenRepository, mockTransactionManager, mockUserRepository } from "../helpers/mocks";

const SESSION_PASSWORD = "a-test-session-password-of-32-characters";

describe("AppleTokenService", () => {
	let repository: ReturnType<typeof mockAppleRefreshTokenRepository>;
	let userRepository: ReturnType<typeof mockUserRepository>;
	let service: AppleTokenService;
	let publicKey: CryptoKey;
	let fetchSpy: ReturnType<typeof vi.spyOn<typeof globalThis, "fetch">>;
	let log: ReturnType<typeof vi.spyOn<typeof console, "error">>;

	beforeEach(async () => {
		const pair = await generateKeyPair("ES256", { extractable: true });
		publicKey = pair.publicKey;
		vi.stubEnv("NUXT_SESSION_PASSWORD", SESSION_PASSWORD);
		vi.stubEnv("NUXT_OAUTH_APPLE_TEAM_ID", "TEAM123");
		vi.stubEnv("NUXT_OAUTH_APPLE_KEY_ID", "KEY123");
		vi.stubEnv("NUXT_OAUTH_APPLE_PRIVATE_KEY", await exportPKCS8(pair.privateKey));
		fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(null, { status: 200 }));
		log = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(console, "warn").mockImplementation(() => {});

		repository = mockAppleRefreshTokenRepository();
		userRepository = mockUserRepository();
		service = new AppleTokenService({
			appleRefreshTokenRepository: repository,
			userRepository,
			transactionManager: mockTransactionManager(),
		});
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	const stored = (clientId: string, token: string, id = 1) => ({
		id,
		user_id: 7,
		client_id: clientId,
		sealed_token: service.sealToken(clientId, token)!.SealedToken,
	});
	const sentParams = () => fetchSpy.mock.calls.map(([, init]) => new URLSearchParams(String(init?.body)));

	describe("sealToken", () => {
		it("encrypts the token, differently each time", () => {
			const first = service.sealToken("net.timehex.app", "apple-refresh-token")!;
			const second = service.sealToken("net.timehex.app", "apple-refresh-token")!;

			expect(first.ClientId).toBe("net.timehex.app");
			expect(first.SealedToken).not.toContain("apple-refresh-token");
			expect(first.SealedToken).not.toBe(second.SealedToken);
		});

		it("has nothing to keep without a token, or without a password to encrypt with", () => {
			expect(service.sealToken("net.timehex.app", null)).toBeNull();
			expect(service.sealToken("net.timehex.app", "")).toBeNull();
			vi.stubEnv("NUXT_SESSION_PASSWORD", "");
			expect(service.sealToken("net.timehex.app", "apple-refresh-token")).toBeNull();
		});
	});

	describe("saveToken", () => {
		const token = { ClientId: "net.timehex.app", SealedToken: "v1.sealed" };

		it("saves it under the account's lock while that Apple ID is linked", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue({ id: 7, apple_id: "a-1" } as RepositoryUser);

			await service.saveToken(7, "a-1", token);

			expect(repository.upsertToken).toHaveBeenCalledWith({ user_id: 7, client_id: "net.timehex.app", sealed_token: "v1.sealed" });
			expect(vi.mocked(userRepository.lockUserAuthTokens).mock.invocationCallOrder[0])
				.toBeLessThan(vi.mocked(userRepository.getUserById).mock.invocationCallOrder[0]!);
		});

		it.each([
			["unlinked", { id: 7, apple_id: null }],
			["linked to another Apple ID", { id: 7, apple_id: "a-2" }],
			["deleted", null],
		])("saves nothing on an account that has meanwhile been %s", async (_name, user) => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(user as RepositoryUser | null);

			await service.saveToken(7, "a-1", token);

			expect(repository.upsertToken).not.toHaveBeenCalled();
		});

		it("never fails the sign-in it belongs to", async () => {
			vi.mocked(userRepository.getUserById).mockRejectedValue(new Error("database"));

			await expect(service.saveToken(7, "a-1", token)).resolves.toBeUndefined();
			await expect(service.saveToken(7, "a-1", null)).resolves.toBeUndefined();
		});
	});

	describe("revokeTokens", () => {
		it("revokes each token as the client it was issued to", async () => {
			const revoked = await service.revokeTokens([stored("net.timehex.app", "native"), stored("net.timehex.web", "web", 2)]);

			expect(revoked).toBe(true);
			expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual(Array(2).fill("https://appleid.apple.com/auth/revoke"));
			const sent = sentParams().sort((a, b) => a.get("client_id")!.localeCompare(b.get("client_id")!));
			expect(sent.map((params) => [params.get("client_id"), params.get("token"), params.get("token_type_hint")])).toEqual([
				["net.timehex.app", "native", "refresh_token"],
				["net.timehex.web", "web", "refresh_token"],
			]);
			for (const params of sent) {
				const { protectedHeader } = await jwtVerify(params.get("client_secret")!, publicKey, {
					issuer: "TEAM123",
					audience: "https://appleid.apple.com",
					subject: params.get("client_id")!,
				});
				expect(protectedHeader).toMatchObject({ alg: "ES256", kid: "KEY123" });
			}
		});

		it("does not claim success when there was nothing to revoke", async () => {
			expect(await service.revokeTokens([])).toBe(false);
			expect(fetchSpy).not.toHaveBeenCalled();
		});

		it("reports false when only some were revoked", async () => {
			fetchSpy.mockImplementation(async (_url, init) =>
				String(init?.body).includes("net.timehex.web")
					? Response.json({ error: "invalid_client" }, { status: 400 })
					: new Response(null, { status: 200 }));

			expect(await service.revokeTokens([stored("net.timehex.app", "native"), stored("net.timehex.web", "web", 2)])).toBe(false);
		});

		it("tries once more when Apple is unavailable", async () => {
			fetchSpy.mockResolvedValueOnce(new Response("busy", { status: 503 }));
			expect(await service.revokeTokens([stored("net.timehex.app", "native")])).toBe(true);
			expect(fetchSpy).toHaveBeenCalledTimes(2);
		});

		it("gives up after the second failure, logging nothing secret", async () => {
			fetchSpy.mockRejectedValue(new DOMException("timed out", "TimeoutError"));

			expect(await service.revokeTokens([stored("net.timehex.app", "native-secret")])).toBe(false);
			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(log).toHaveBeenCalledTimes(1);
			expect(JSON.stringify(log.mock.calls)).not.toContain("native-secret");
		});

		it("takes a refusal as final, and logs which one it was", async () => {
			fetchSpy.mockResolvedValue(Response.json({ error: "invalid_client" }, { status: 400 }));

			expect(await service.revokeTokens([stored("net.timehex.app", "native")])).toBe(false);
			expect(fetchSpy).toHaveBeenCalledTimes(1);
			expect(log).toHaveBeenCalledWith(expect.objectContaining({ code: "INVALID_CLIENT" }));
		});

		it.each([
			["the signing key is not configured", "NUXT_OAUTH_APPLE_PRIVATE_KEY", ""],
			["the signing key is not a key", "NUXT_OAUTH_APPLE_PRIVATE_KEY", "not-a-key"],
			["the session password has changed", "NUXT_SESSION_PASSWORD", "another-session-password-of-32-chars!"],
		])("reports false without asking Apple when %s", async (_name, variable, value) => {
			const token = stored("net.timehex.app", "native");
			vi.stubEnv(variable, value);

			expect(await service.revokeTokens([token])).toBe(false);
			expect(fetchSpy).not.toHaveBeenCalled();
		});
	});
});

describe("sealSecret and openSecret", () => {
	beforeEach(() => vi.stubEnv("NUXT_SESSION_PASSWORD", SESSION_PASSWORD));
	afterEach(() => vi.unstubAllEnvs());

	it("open what they sealed, for the same purpose only", () => {
		const sealed = sealSecret("sécret", "one")!;
		expect(openSecret(sealed, "one")).toBe("sécret");
		expect(openSecret(sealed, "two")).toBeNull();
	});

	it("refuse altered and malformed text", () => {
		const sealed = sealSecret("secret", "one")!;
		const altered = sealed.slice(0, 10) + (sealed[10] === "A" ? "B" : "A") + sealed.slice(11);
		for (const text of [altered, sealed.replace("v1", "v2"), sealed.slice(0, 12), "v1.", "plain", ""]) {
			expect(openSecret(text, "one")).toBeNull();
		}
	});
});
