import { createHash } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import type { JWTVerifyGetKey } from "jose";
import { AppleAuthService } from "~~/app/utils/server/services/AppleAuthService";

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

describe("AppleAuthService", () => {
	let signingKey: CryptoKey;
	let service: TestAppleAuthService;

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
		new SignJWT({ email: "relay@privaterelay.appleid.com", email_verified: "true", ...claims })
			.setProtectedHeader({ alg: "RS256" })
			.setIssuer(issuer)
			.setAudience(audience)
			.setSubject("001234.abcdef.5678")
			.setIssuedAt()
			.setExpirationTime(expiresIn)
			.sign(key);

	it("returns the identity claims for a valid token", async () => {
		const identity = await service.verifyIdentityToken(await signToken({ is_private_email: "true" }));

		expect(identity).toEqual({
			AppleUserId: "001234.abcdef.5678",
			Email: "relay@privaterelay.appleid.com",
			EmailVerified: true,
			IsPrivateEmail: true,
		});
	});

	it("handles boolean email_verified and a missing email claim", async () => {
		const token = await new SignJWT({ email_verified: true })
			.setProtectedHeader({ alg: "RS256" })
			.setIssuer("https://appleid.apple.com")
			.setAudience("net.timehex.app")
			.setSubject("001234.abcdef.5678")
			.setIssuedAt()
			.setExpirationTime("10m")
			.sign(signingKey);

		const identity = await service.verifyIdentityToken(token);

		expect(identity).toEqual({
			AppleUserId: "001234.abcdef.5678",
			Email: null,
			EmailVerified: true,
			IsPrivateEmail: false,
		});
	});

	it("accepts any audience in the comma-separated APPLE_CLIENT_IDS list", async () => {
		vi.stubEnv("APPLE_CLIENT_IDS", "net.timehex.app, net.timehex.web");

		const identity = await service.verifyIdentityToken(
			await signToken({}, { audience: "net.timehex.web" }),
		);

		expect(identity).not.toBeNull();
	});

	it("rejects a token for a different audience", async () => {
		expect(await service.verifyIdentityToken(await signToken({}, { audience: "com.other.app" }))).toBeNull();
	});

	it("rejects a token from a different issuer", async () => {
		expect(
			await service.verifyIdentityToken(await signToken({}, { issuer: "https://evil.example.com" })),
		).toBeNull();
	});

	it("rejects an expired token", async () => {
		expect(await service.verifyIdentityToken(await signToken({}, { expiresIn: "-10m" }))).toBeNull();
	});

	it("rejects a token signed with a different key", async () => {
		const { privateKey: otherKey } = await generateKeyPair("RS256");

		expect(await service.verifyIdentityToken(await signToken({}, {}, otherKey))).toBeNull();
	});

	it("rejects everything when APPLE_CLIENT_IDS is not configured", async () => {
		vi.stubEnv("APPLE_CLIENT_IDS", "");

		expect(await service.verifyIdentityToken(await signToken())).toBeNull();
	});

	it("verifies the nonce claim against the sha256 of the raw nonce when provided", async () => {
		const rawNonce = "raw-nonce-value";
		const hashedNonce = createHash("sha256").update(rawNonce).digest("hex");

		expect(await service.verifyIdentityToken(await signToken({ nonce: hashedNonce }), rawNonce)).not.toBeNull();
		expect(await service.verifyIdentityToken(await signToken({ nonce: hashedNonce }), "wrong-nonce")).toBeNull();
		expect(await service.verifyIdentityToken(await signToken(), rawNonce)).toBeNull();
	});

	it("rejects garbage that is not a JWT", async () => {
		expect(await service.verifyIdentityToken("not-a-jwt")).toBeNull();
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

		it("round-trips the account and the Apple identity", async () => {
			const token = await service.createPendingLinkToken(7, identity);

			expect(await service.verifyPendingLinkToken(token!)).toEqual({ UserId: 7, Identity: identity });
		});

		it("is not interchangeable with a link token, either way", async () => {
			const linkToken = await service.createLinkToken(7);
			const pendingToken = await service.createPendingLinkToken(7, identity);

			expect(await service.verifyPendingLinkToken(linkToken!)).toBeNull();
			expect(await service.verifyLinkToken(pendingToken!)).toBeNull();
		});

		it("expires after two minutes", async () => {
			vi.useFakeTimers();
			try {
				const token = await service.createPendingLinkToken(7, identity);
				vi.advanceTimersByTime(121_000);

				expect(await service.verifyPendingLinkToken(token!)).toBeNull();
			} finally {
				vi.useRealTimers();
			}
		});

		it("refuses to mint without a session password", async () => {
			vi.stubEnv("NUXT_SESSION_PASSWORD", "");

			expect(await service.createPendingLinkToken(7, identity)).toBeNull();
		});
	});

	describe("sign-in intent tokens (SEC2-1)", () => {
		beforeEach(() => {
			vi.stubEnv("NUXT_SESSION_PASSWORD", "a-test-session-password-32-chars!!");
		});

		it("round-trips unbound and state-bound sign-in tokens and rejects mismatches", async () => {
			const unbound = await service.createSigninToken();
			const bound = await service.createSigninToken("oauth-state-xyz");

			expect(await service.verifySigninToken(unbound!)).toBe(true);
			expect(await service.verifySigninToken(unbound!, "oauth-state-xyz")).toBe(false);
			expect(await service.verifySigninToken(bound!, "oauth-state-xyz")).toBe(true);
			expect(await service.verifySigninToken(bound!, "oauth-state-other")).toBe(false);
			expect(await service.verifySigninToken(bound!)).toBe(false);
		});

		it("is not interchangeable with link or pending link tokens", async () => {
			const linkToken = await service.createLinkToken(7, 300, "state-1");
			const signinToken = await service.createSigninToken("state-1");

			expect(await service.verifySigninToken(linkToken!, "state-1")).toBe(false);
			expect(await service.verifyLinkToken(signinToken!, "state-1")).toBeNull();
		});

		it("expires after ten minutes", async () => {
			vi.useFakeTimers();
			try {
				const token = await service.createSigninToken("state-1", 600);
				expect(await service.verifySigninToken(token!, "state-1")).toBe(true);

				vi.advanceTimersByTime(601_000);
				expect(await service.verifySigninToken(token!, "state-1")).toBe(false);
			} finally {
				vi.useRealTimers();
			}
		});
		it("uses an explicit signing secret (runtimeConfig fallback) even when NUXT_SESSION_PASSWORD is unset", async () => {
			vi.stubEnv("NUXT_SESSION_PASSWORD", "");
			const runtimeSecret = "runtime-config-session-secret-32!!";

			const signin = await service.createSigninToken("state-rc", 600, runtimeSecret);
			const link = await service.createLinkToken(7, 300, "state-rc", runtimeSecret);
			const pending = await service.createPendingLinkToken(
				7,
				{ AppleUserId: "sub-1", Email: "a@example.com", EmailVerified: true, IsPrivateEmail: false },
				runtimeSecret,
			);

			expect(await service.verifySigninToken(signin!, "state-rc", runtimeSecret)).toBe(true);
			expect(await service.verifyLinkToken(link!, "state-rc", runtimeSecret)).toBe(7);
			expect(await service.verifyPendingLinkToken(pending!, runtimeSecret)).toMatchObject({ UserId: 7 });
			expect(await service.verifySigninToken(signin!, "state-rc", null)).toBe(false);
		});
	});
});
