import { createHash } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from "jose";
import type { JWTVerifyGetKey } from "jose";
import { AppleAuthService } from "~~/app/utils/server/services/AppleAuthService";
import type { AppleWebOAuthConfig } from "~~/app/utils/server/services/interfaces/IAppleAuthService";

// Verifies against a locally generated keypair instead of Apple's remote JWKS
// so the claim validation (issuer, audience, expiry, nonce) is exercised on
// real signed tokens without any network access.
class TestAppleAuthService extends AppleAuthService {
	constructor(private readonly getKey: JWTVerifyGetKey) {
		super();
	}

	protected override getKeyResolver(): JWTVerifyGetKey {
		return this.getKey;
	}
}

// Every identity token must carry a nonce (#287, SEC-4), so the tokens below
// are signed with the digest of this one unless a test says otherwise.
const RAW_NONCE = "raw-nonce-default";
const HASHED_NONCE = createHash("sha256").update(RAW_NONCE).digest("hex");

describe("AppleAuthService", () => {
	let signingKey: CryptoKey;
	let service: TestAppleAuthService;
	const verify = (token: string, rawNonce: string = RAW_NONCE) => service.verifyIdentityToken(token, rawNonce);

	beforeEach(async () => {
		vi.stubEnv("APPLE_CLIENT_IDS", "net.timehex.app");
		vi.spyOn(console, "error").mockImplementation(() => {});

		const { publicKey, privateKey } = await generateKeyPair("RS256");
		signingKey = privateKey;
		service = new TestAppleAuthService(async () => publicKey);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	const signToken = (
		claims: Record<string, unknown> = {},
		{ issuer = "https://appleid.apple.com", audience = "net.timehex.app", expiresIn = "10m" } = {},
		key: CryptoKey = signingKey,
	) =>
		new SignJWT({ email: "relay@privaterelay.appleid.com", email_verified: "true", nonce: HASHED_NONCE, ...claims })
			.setProtectedHeader({ alg: "RS256" })
			.setIssuer(issuer)
			.setAudience(audience)
			.setSubject("001234.abcdef.5678")
			.setIssuedAt()
			.setExpirationTime(expiresIn)
			.sign(key);

	it("returns the identity claims for a valid token", async () => {
		const identity = await verify(await signToken({ is_private_email: "true" }));

		expect(identity).toEqual({
			ClientId: "net.timehex.app",
			AppleUserId: "001234.abcdef.5678",
			Email: "relay@privaterelay.appleid.com",
			EmailVerified: true,
			IsPrivateEmail: true,
		});
	});

	it("handles boolean email_verified and a missing email claim", async () => {
		const token = await new SignJWT({ email_verified: true, nonce: HASHED_NONCE })
			.setProtectedHeader({ alg: "RS256" })
			.setIssuer("https://appleid.apple.com")
			.setAudience("net.timehex.app")
			.setSubject("001234.abcdef.5678")
			.setIssuedAt()
			.setExpirationTime("10m")
			.sign(signingKey);

		const identity = await verify(token);

		expect(identity).toEqual({
			ClientId: "net.timehex.app",
			AppleUserId: "001234.abcdef.5678",
			Email: null,
			EmailVerified: true,
			IsPrivateEmail: false,
		});
	});

	it("accepts any audience in the comma-separated APPLE_CLIENT_IDS list", async () => {
		vi.stubEnv("APPLE_CLIENT_IDS", "net.timehex.app, net.timehex.web");

		const identity = await verify(
			await signToken({}, { audience: "net.timehex.web" }),
		);

		// The client matters: Apple revokes a token only for the one it was issued to.
		expect(identity?.ClientId).toBe("net.timehex.web");
	});

	it("rejects a token for a different audience", async () => {
		expect(await verify(await signToken({}, { audience: "com.other.app" }))).toBeNull();
	});

	it("rejects a token from a different issuer", async () => {
		expect(
			await verify(await signToken({}, { issuer: "https://evil.example.com" })),
		).toBeNull();
	});

	it("rejects an expired token", async () => {
		expect(await verify(await signToken({}, { expiresIn: "-10m" }))).toBeNull();
	});

	it("rejects a token signed with a different key", async () => {
		const { privateKey: otherKey } = await generateKeyPair("RS256");

		expect(await verify(await signToken({}, {}, otherKey))).toBeNull();
	});

	it("rejects everything when APPLE_CLIENT_IDS is not configured", async () => {
		vi.stubEnv("APPLE_CLIENT_IDS", "");

		expect(await verify(await signToken())).toBeNull();
	});

	it("verifies the nonce claim against the sha256 of the raw nonce", async () => {
		const rawNonce = "raw-nonce-value";
		const hashedNonce = createHash("sha256").update(rawNonce).digest("hex");

		expect(await verify(await signToken({ nonce: hashedNonce }), rawNonce)).not.toBeNull();
		expect(await verify(await signToken({ nonce: hashedNonce }), "wrong-nonce")).toBeNull();
		expect(await verify(await signToken(), rawNonce)).toBeNull();
	});

	// #287, SEC-4: without a nonce a captured token could be replayed.
	it("refuses a token verified without a nonce, and one that carries none", async () => {
		expect(await verify(await signToken(), "")).toBeNull();
		expect(await service.verifyIdentityToken(await signToken(), undefined as unknown as string)).toBeNull();
		expect(await verify(await signToken({ nonce: undefined }))).toBeNull();
	});

	it("rejects garbage that is not a JWT", async () => {
		expect(await verify("not-a-jwt")).toBeNull();
	});

	describe("link tokens", () => {
		beforeEach(() => {
			vi.stubEnv("NUXT_SESSION_PASSWORD", "a-test-session-password-32-chars!!");
		});

		it("round-trips a user id", async () => {
			const token = await service.createLinkToken(7);

			expect(token).not.toBeNull();
			expect(await service.verifyLinkToken(token!)).toBe(7);
		});

		it("rejects a tampered or foreign token", async () => {
			const token = await service.createLinkToken(7);
			vi.stubEnv("NUXT_SESSION_PASSWORD", "a-different-session-password-32ch!");

			expect(await service.verifyLinkToken(token!)).toBeNull();
			expect(await service.verifyLinkToken("not-a-jwt")).toBeNull();
		});

		it("rejects an identity token passed as a link token (audience mismatch)", async () => {
			expect(await service.verifyLinkToken(await signToken())).toBeNull();
		});

		it("honors a shorter custom TTL", async () => {
			vi.useFakeTimers();
			try {
				const token = await service.createLinkToken(7, 300);
				expect(await service.verifyLinkToken(token!)).toBe(7);

				vi.advanceTimersByTime(301_000);
				expect(await service.verifyLinkToken(token!)).toBeNull();
			} finally {
				vi.useRealTimers();
			}
		});

		it("binds link tokens to an OAuth state and rejects unbound or mismatched state", async () => {
			const unbound = await service.createLinkToken(7, 300);
			const bound = await service.createLinkToken(7, 300, "oauth-state-abc");

			expect(await service.verifyLinkToken(unbound!)).toBe(7);
			expect(await service.verifyLinkToken(unbound!, "oauth-state-abc")).toBeNull();
			expect(await service.verifyLinkToken(bound!, "oauth-state-abc")).toBe(7);
			expect(await service.verifyLinkToken(bound!, "oauth-state-other")).toBeNull();
			expect(await service.verifyLinkToken(bound!)).toBeNull();
		});

		it("refuses to mint or verify without a session password", async () => {
			const token = await service.createLinkToken(7);
			vi.stubEnv("NUXT_SESSION_PASSWORD", "");

			expect(await service.createLinkToken(7)).toBeNull();
			expect(await service.verifyLinkToken(token!)).toBeNull();
		});
	});

	describe("pending link tokens (SEC2-1)", () => {
		const identity = { AppleUserId: "apple-sub-1", Email: "s@example.com", EmailVerified: true, IsPrivateEmail: false };

		beforeEach(() => {
			vi.stubEnv("NUXT_SESSION_PASSWORD", "a-test-session-password-32-chars!!");
		});

		it("round-trips the account, attempt state, session key, and Apple identity", async () => {
			const token = await service.createPendingLinkToken(7, identity, "oauth-state-1", "id:sess-1|at:1000");

			expect(await service.verifyPendingLinkToken(token!)).toEqual({
				UserId: 7,
				State: "oauth-state-1",
				SessionKey: "id:sess-1|at:1000",
				Identity: identity,
				AppleToken: null,
			});
		});

		it("is not interchangeable with a link or flow token", async () => {
			const linkToken = await service.createLinkToken(7);
			const flowToken = await service.createFlowToken({ Intent: "link", State: "s1", UserId: 7, SessionKey: null });
			const pendingToken = await service.createPendingLinkToken(7, identity, "s1");

			expect(await service.verifyPendingLinkToken(linkToken!)).toBeNull();
			expect(await service.verifyPendingLinkToken(flowToken!)).toBeNull();
			expect(await service.verifyLinkToken(pendingToken!)).toBeNull();
			expect(await service.verifyFlowToken(pendingToken!, "s1")).toBeNull();
		});

		it("expires after two minutes", async () => {
			vi.useFakeTimers();
			try {
				const token = await service.createPendingLinkToken(7, identity, "oauth-state-1");
				vi.advanceTimersByTime(121_000);

				expect(await service.verifyPendingLinkToken(token!)).toBeNull();
			} finally {
				vi.useRealTimers();
			}
		});

		it("refuses to mint without a session password", async () => {
			vi.stubEnv("NUXT_SESSION_PASSWORD", "");

			expect(await service.createPendingLinkToken(7, identity, "oauth-state-1")).toBeNull();
		});
	});

	describe("unified Apple web flow tokens (SEC2-1)", () => {
		beforeEach(() => {
			vi.stubEnv("NUXT_SESSION_PASSWORD", "a-test-session-password-32-chars!!");
		});

		it("round-trips signin and link flows and rejects state mismatches", async () => {
			const signinToken = await service.createFlowToken({
				Intent: "signin",
				State: "state-signin",
				Timezone: "Europe/Kyiv",
			}, 600);
			const linkToken = await service.createFlowToken({
				Intent: "link",
				State: "state-link",
				UserId: 7,
				SessionKey: "id:sess-1|at:1234",
			}, 300);

			expect(await service.verifyFlowToken(signinToken!, "state-signin")).toEqual({
				Intent: "signin",
				State: "state-signin",
				Timezone: "Europe/Kyiv",
			});
			expect(await service.verifyFlowToken(signinToken!, "wrong-state")).toBeNull();
			expect(await service.verifyFlowToken(linkToken!, "state-link")).toEqual({
				Intent: "link",
				State: "state-link",
				UserId: 7,
				SessionKey: "id:sess-1|at:1234",
			});
			expect(await service.verifyFlowToken(linkToken!, "wrong-state")).toBeNull();
		});

		it("is not interchangeable with link or pending link tokens", async () => {
			const linkToken = await service.createLinkToken(7, 300, "state-1");
			const flowToken = await service.createFlowToken({ Intent: "signin", State: "state-1", Timezone: null });

			expect(await service.verifyFlowToken(linkToken!, "state-1")).toBeNull();
			expect(await service.verifyLinkToken(flowToken!, "state-1")).toBeNull();
		});

		it("honors the requested TTL", async () => {
			vi.useFakeTimers();
			try {
				const token = await service.createFlowToken({ Intent: "signin", State: "state-1", Timezone: null }, 600);
				expect(await service.verifyFlowToken(token!, "state-1")).not.toBeNull();

				vi.advanceTimersByTime(601_000);
				expect(await service.verifyFlowToken(token!, "state-1")).toBeNull();
			} finally {
				vi.useRealTimers();
			}
		});

		it("uses an explicit signing secret (runtimeConfig fallback) even when NUXT_SESSION_PASSWORD is unset", async () => {
			vi.stubEnv("NUXT_SESSION_PASSWORD", "");
			const runtimeSecret = "runtime-config-session-secret-32!!";

			const flow = await service.createFlowToken({ Intent: "signin", State: "state-rc", Timezone: "Asia/Tokyo" }, 600, runtimeSecret);
			const link = await service.createLinkToken(7, 300, "state-rc", runtimeSecret);
			const pending = await service.createPendingLinkToken(
				7,
				{ AppleUserId: "sub-1", Email: "a@example.com", EmailVerified: true, IsPrivateEmail: false },
				"state-rc",
				"id:s1",
				runtimeSecret,
			);

			expect(await service.verifyFlowToken(flow!, "state-rc", runtimeSecret)).toEqual({
				Intent: "signin",
				State: "state-rc",
				Timezone: "Asia/Tokyo",
			});
			expect(await service.verifyLinkToken(link!, "state-rc", runtimeSecret)).toBe(7);
			expect(await service.verifyPendingLinkToken(pending!, runtimeSecret)).toMatchObject({
				UserId: 7,
				State: "state-rc",
				SessionKey: "id:s1",
			});
			expect(await service.verifyFlowToken(flow!, "state-rc", null)).toBeNull();
		});
	});

	describe("exchangeWebAuthorizationCode", () => {
		let config: AppleWebOAuthConfig;
		let clientSecretVerificationKey: CryptoKey;

		beforeEach(async () => {
			const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
			clientSecretVerificationKey = publicKey;
			config = {
				teamId: "TEAM123",
				keyId: "KEY123",
				privateKey: await exportPKCS8(privateKey),
				clientId: "net.timehex.web",
				redirectURL: "https://timehex.net/api/auth/appleweb",
			};
		});

		it("signs an ES256 client_secret, exchanges the code, and verifies the returned id_token", async () => {
			const idToken = await signToken({}, { audience: config.clientId });

			let capturedBody = "";
			vi.spyOn(globalThis, "fetch").mockImplementationOnce(async (_url, init) => {
				capturedBody = String(init?.body ?? "");
				return Response.json({ id_token: idToken, refresh_token: "apple-refresh-token" });
			});

			const payload = await service.exchangeWebAuthorizationCode("auth-code-123", config);

			expect(payload.sub).toBe("001234.abcdef.5678");
			expect(payload.refreshToken).toBe("apple-refresh-token");
			const params = new URLSearchParams(capturedBody);
			expect(params.get("code")).toBe("auth-code-123");
			expect(params.get("client_id")).toBe("net.timehex.web");
			expect(params.get("redirect_uri")).toBe("https://timehex.net/api/auth/appleweb");
			expect(params.get("grant_type")).toBe("authorization_code");

			const clientSecret = params.get("client_secret")!;
			const verifiedSecret = await jwtVerify(clientSecret, clientSecretVerificationKey, {
				issuer: "TEAM123",
				audience: "https://appleid.apple.com",
				subject: "net.timehex.web",
			});
			expect(verifiedSecret.protectedHeader.kid).toBe("KEY123");
		});

		it("throws a sanitized error without leaking client_secret or code when Apple rejects the exchange", async () => {
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				Response.json({ error: "invalid_grant" }, { status: 400 }),
			);

			const error = await service.exchangeWebAuthorizationCode("secret-auth-code-xyz", config)
				.catch((err: unknown) => err);

			expect(error).toBeInstanceOf(Error);
			expect((error as Error).message).toContain("invalid_grant");
			expect((error as Error).message).not.toContain("secret-auth-code-xyz");
		});

		it.each([
			{
				scenario: "a token for a different audience",
				responseBody: async () => ({ id_token: await signToken({}, { audience: "com.other.app" }) }),
				expectedError: { code: "ERR_JWT_CLAIM_VALIDATION_FAILED", claim: "aud" },
			},
			{
				scenario: "a token from a different issuer",
				responseBody: async () => ({
					id_token: await signToken({}, { audience: config.clientId, issuer: "https://other.example.com" }),
				}),
				expectedError: { code: "ERR_JWT_CLAIM_VALIDATION_FAILED", claim: "iss" },
			},
			{
				scenario: "an expired token",
				responseBody: async () => ({
					id_token: await signToken({}, { audience: config.clientId, expiresIn: "-10m" }),
				}),
				expectedError: { code: "ERR_JWT_EXPIRED" },
			},
			{
				scenario: "a token signed with an unpublished key",
				responseBody: async () => {
					const { privateKey: otherKey } = await generateKeyPair("RS256");
					return { id_token: await signToken({}, { audience: config.clientId }, otherKey) };
				},
				expectedError: { code: "ERR_JWS_SIGNATURE_VERIFICATION_FAILED" },
			},
			{
				scenario: "a malformed token",
				responseBody: () => ({ id_token: "not-a-jwt" }),
				expectedError: { code: "ERR_JWS_INVALID" },
			},
			{
				scenario: "no id_token",
				responseBody: () => ({}),
				expectedError: { message: expect.stringContaining("Apple token exchange failed") },
			},
		])("rejects an HTTP 200 response with $scenario", async ({ responseBody, expectedError }) => {
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(await responseBody()));

			await expect(service.exchangeWebAuthorizationCode("auth-code-123", config))
				.rejects.toMatchObject(expectedError);
		});
	});

	describe("exchangeNativeAuthorizationCode", () => {
		const identity = {
			ClientId: "net.timehex.app",
			AppleUserId: "001234.abcdef.5678",
			Email: null,
			EmailVerified: false,
			IsPrivateEmail: false,
		};
		let clientSecretVerificationKey: CryptoKey;

		beforeEach(async () => {
			const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
			clientSecretVerificationKey = publicKey;
			vi.stubEnv("NUXT_OAUTH_APPLE_TEAM_ID", "TEAM123");
			vi.stubEnv("NUXT_OAUTH_APPLE_KEY_ID", "KEY123");
			// As .env files hold it, with the line breaks escaped.
			vi.stubEnv("NUXT_OAUTH_APPLE_PRIVATE_KEY", (await exportPKCS8(privateKey)).replaceAll("\n", "\\n"));
		});

		it("trades the code as the app's own client, without a redirect_uri", async () => {
			const idToken = await signToken();
			const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				Response.json({ id_token: idToken, refresh_token: "apple-refresh-token" }),
			);

			expect(await service.exchangeNativeAuthorizationCode("native-code", identity)).toBe("apple-refresh-token");

			const params = new URLSearchParams(String(fetchSpy.mock.calls[0]![1]?.body));
			expect(params.get("code")).toBe("native-code");
			expect(params.get("client_id")).toBe("net.timehex.app");
			expect(params.has("redirect_uri")).toBe(false);
			await jwtVerify(params.get("client_secret")!, clientSecretVerificationKey, {
				issuer: "TEAM123",
				audience: "https://appleid.apple.com",
				subject: "net.timehex.app",
			});
		});

		it("discards the token of a different Apple user", async () => {
			const idToken = await signToken();
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				Response.json({ id_token: idToken, refresh_token: "apple-refresh-token" }),
			);

			expect(await service.exchangeNativeAuthorizationCode("c", { ...identity, AppleUserId: "somebody-else" })).toBeNull();
		});

		it("asks Apple nothing without a signing key", async () => {
			vi.stubEnv("NUXT_OAUTH_APPLE_KEY_ID", "");
			const fetchSpy = vi.spyOn(globalThis, "fetch");

			expect(await service.exchangeNativeAuthorizationCode("c", identity)).toBeNull();
			expect(fetchSpy).not.toHaveBeenCalled();
		});

		it("answers null and logs Apple's error code when it refuses, without the code itself", async () => {
			const log = vi.spyOn(console, "error").mockImplementation(() => {});
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ error: "invalid_client" }, { status: 400 }));

			expect(await service.exchangeNativeAuthorizationCode("secret-code", identity)).toBeNull();
			expect(log).toHaveBeenCalledWith(expect.objectContaining({ code: "INVALID_CLIENT" }));
			expect(JSON.stringify(log.mock.calls)).not.toContain("secret-code");
		});

		it.each([
			["Apple cannot be reached", () => Promise.reject(new TypeError("fetch failed"))],
			["the answer has no refresh token", async () => Response.json({ id_token: await signToken() })],
		])("answers null when %s", async (_name, answer) => {
			vi.spyOn(globalThis, "fetch").mockImplementationOnce(answer as typeof fetch);

			expect(await service.exchangeNativeAuthorizationCode("c", identity)).toBeNull();
		});
	});
});
