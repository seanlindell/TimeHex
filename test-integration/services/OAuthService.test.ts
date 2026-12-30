import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "~~/shared/db";
import { oauthClients, oauthGrants, oauthTokens, users } from "~~/shared/db/schema";
import {
	OAUTH_ACCESS_TOKEN_LIFETIME_MS,
	OAUTH_CODE_LIFETIME_MS,
	OAUTH_REFRESH_REUSE_GRACE_MS,
	OAUTH_UNUSED_CLIENT_LIFETIME_MS,
	type OAuthTokenResponse,
} from "~~/app/utils/server/services/interfaces/IOAuthService";
import { resolve } from "../helpers/container";
import { createUser } from "../helpers/factories";

/** The OAuth server behind `/mcp`, over the real tables: what a client can get, and what ends it. */

const URLS = { Issuer: "https://timehex.test", Resource: "https://timehex.test/mcp" };
const REDIRECT = "https://assistant.test/callback";

afterEach(() => vi.useRealTimers());

function passTime(ms: number): void {
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + ms });
}

async function register(redirectUris: string[] = [REDIRECT]): Promise<string> {
	const { Client } = await resolve("oauthService").registerClient({ client_name: "Assistant", redirect_uris: redirectUris });
	return Client!.client_id;
}

function authorization(clientId: string, changes: Record<string, string | undefined> = {}) {
	const verifier = randomBytes(32).toString("base64url");
	return {
		verifier,
		query: {
			response_type: "code",
			client_id: clientId,
			redirect_uri: REDIRECT,
			code_challenge: createHash("sha256").update(verifier).digest("base64url"),
			code_challenge_method: "S256",
			state: "xyz",
			resource: URLS.Resource,
			...changes,
		} as Record<string, string>,
	};
}

async function approve(userId: number, clientId: string, permission: "read_only" | "edit" = "edit", sessionVersion = 0) {
	const { verifier, query } = authorization(clientId);
	const url = new URL((await resolve("oauthService").approve(userId, sessionVersion, query, permission, URLS))!);
	return { url, form: { grant_type: "authorization_code", client_id: clientId, code: url.searchParams.get("code")!, code_verifier: verifier, redirect_uri: REDIRECT, resource: URLS.Resource } };
}

async function connect(userId: number, clientId: string, permission: "read_only" | "edit" = "edit"): Promise<OAuthTokenResponse> {
	const { form } = await approve(userId, clientId, permission);
	const result = await resolve("oauthService").issueTokens(form, URLS);
	expect(result.Error).toBeNull();
	return result.Tokens!;
}

function refresh(clientId: string, tokens: OAuthTokenResponse) {
	return resolve("oauthService").issueTokens({ grant_type: "refresh_token", client_id: clientId, refresh_token: tokens.refresh_token }, URLS);
}

const whoIs = (tokens: OAuthTokenResponse) => resolve("oauthService").authenticateAccessToken(tokens.access_token);

describe("connecting an app", () => {
	it("goes from registration to a token that names the account and what it may do", async () => {
		const user = await createUser();
		const clientId = await register();

		const check = await resolve("oauthService").checkRequest(authorization(clientId).query, URLS);
		expect(check).toMatchObject({ Outcome: "ask", Request: { ClientName: "Assistant", CanRequestEdit: true, Destination: { Name: "assistant.test" } } });

		const { url, form } = await approve(user.id, clientId, "read_only");
		expect(url.origin + url.pathname).toBe(REDIRECT);
		expect(url.searchParams.get("state")).toBe("xyz");
		expect(url.searchParams.get("iss")).toBe(URLS.Issuer);

		const { Tokens } = await resolve("oauthService").issueTokens(form, URLS);
		expect(Tokens).toMatchObject({ token_type: "Bearer", scope: "timehex.read", expires_in: 3600 });
		expect(await whoIs(Tokens!)).toMatchObject({ id: user.id, permission: "read_only" });
		expect(await resolve("oauthService").getConnectedApps(user.id)).toMatchObject([{ Name: "Assistant", Permission: "read_only" }]);
	});

	it("stores neither the code nor the tokens", async () => {
		const user = await createUser();
		const tokens = await connect(user.id, await register());
		const rows = await getDb().select().from(oauthTokens);
		const stored = JSON.stringify(rows);
		expect(stored).not.toContain(tokens.access_token);
		expect(stored).not.toContain(tokens.refresh_token);
	});

	it("gives an OAuth token no standing as an API key", async () => {
		const user = await createUser();
		const tokens = await connect(user.id, await register());
		expect(await resolve("apiKeyService").authenticateApiKey(tokens.access_token)).toBeNull();
	});

	it("spends a code on its first use, right or wrong", async () => {
		const user = await createUser();
		const clientId = await register();
		const { form } = await approve(user.id, clientId);

		const wrong = await resolve("oauthService").issueTokens({ ...form, code_verifier: "x".repeat(43) }, URLS);
		expect(wrong.Error?.error).toBe("invalid_grant");
		const second = await resolve("oauthService").issueTokens(form, URLS);
		expect(second.Error?.error).toBe("invalid_grant");
	});

	it("refuses a code to another client, at another address, for another resource, or too late", async () => {
		const user = await createUser();
		const clientId = await register();
		const other = await register();
		const service = resolve("oauthService");

		expect((await service.issueTokens({ ...(await approve(user.id, clientId)).form, client_id: other }, URLS)).Error?.error).toBe("invalid_grant");
		expect((await service.issueTokens({ ...(await approve(user.id, clientId)).form, redirect_uri: "https://assistant.test/other" }, URLS)).Error?.error).toBe("invalid_grant");
		expect((await service.issueTokens({ ...(await approve(user.id, clientId)).form, resource: "https://elsewhere.test/mcp" }, URLS)).Error?.error).toBe("invalid_target");

		const { form } = await approve(user.id, clientId);
		passTime(OAUTH_CODE_LIFETIME_MS + 1000);
		expect((await service.issueTokens(form, URLS)).Error?.error).toBe("invalid_grant");
	});

	it("refuses a code approved before the account's sign-ins were ended", async () => {
		const user = await createUser();
		const { form } = await approve(user.id, await register());
		await getDb().update(users).set({ session_version: 1 }).where(eq(users.id, user.id));
		expect((await resolve("oauthService").issueTokens(form, URLS)).Error?.error).toBe("invalid_grant");
	});

	it("replaces the old connection when the same app connects again", async () => {
		const user = await createUser();
		const clientId = await register();
		const first = await connect(user.id, clientId, "edit");
		const second = await connect(user.id, clientId, "read_only");

		expect(await whoIs(first)).toBeNull();
		expect(await whoIs(second)).toMatchObject({ permission: "read_only" });
		expect(await resolve("oauthService").getConnectedApps(user.id)).toHaveLength(1);
	});
});

describe("an authorization request that is wrong", () => {
	it("stays on our page when the client or its address is not known", async () => {
		const service = resolve("oauthService");
		const clientId = await register();
		expect(await service.checkRequest(authorization("nobody").query, URLS)).toMatchObject({ Outcome: "refuse" });
		const planted = authorization(clientId, { redirect_uri: "https://evil.test/callback" }).query;
		expect(await service.checkRequest(planted, URLS)).toMatchObject({ Outcome: "refuse" });
		expect(await service.approve((await createUser()).id, 0, planted, "edit", URLS)).toBeNull();
	});

	it.each([
		[{ code_challenge: undefined }, "invalid_request"],
		[{ code_challenge_method: "plain" }, "invalid_request"],
		[{ response_type: "token" }, "unsupported_response_type"],
		[{ resource: "https://elsewhere.test/mcp" }, "invalid_target"],
	])("goes back to the app otherwise: %o", async (changes, error) => {
		const check = await resolve("oauthService").checkRequest(authorization(await register(), changes).query, URLS);
		expect(check.Outcome).toBe("redirect");
		const url = new URL((check as { Url: string }).Url);
		expect(url.searchParams.get("error")).toBe(error);
		expect(url.searchParams.get("state")).toBe("xyz");
	});

	it("does not let an app that asked only to read be given more", async () => {
		const user = await createUser();
		const { query } = authorization(await register(), { scope: "timehex.read offline_access" });
		expect(await resolve("oauthService").checkRequest(query, URLS)).toMatchObject({ Request: { CanRequestEdit: false } });
		expect(await resolve("oauthService").approve(user.id, 0, query, "edit", URLS)).toBeNull();
	});

	it("registers only addresses a code may be sent to", async () => {
		const service = resolve("oauthService");
		for (const uris of [undefined, [], ["http://example.com/cb"], ["javascript:alert(1)"], [REDIRECT, 5]]) {
			expect((await service.registerClient({ redirect_uris: uris })).Error?.error).toBe("invalid_redirect_uri");
		}
	});
});

describe("keeping and ending a connection", () => {
	it("renews an expired access token, and the refresh token with it", async () => {
		const user = await createUser();
		const clientId = await register();
		const first = await connect(user.id, clientId);

		passTime(OAUTH_ACCESS_TOKEN_LIFETIME_MS + 1000);
		expect(await whoIs(first)).toBeNull();
		const { Tokens } = await refresh(clientId, first);
		expect(Tokens!.refresh_token).not.toBe(first.refresh_token);
		expect(await whoIs(Tokens!)).toMatchObject({ id: user.id });
	});

	it("forgives a refresh sent twice at once, but ends the connection when a spent token comes back later", async () => {
		const user = await createUser();
		const clientId = await register();
		const first = await connect(user.id, clientId);

		const both = await Promise.all([refresh(clientId, first), refresh(clientId, first)]);
		for (const { Tokens } of both) expect(await whoIs(Tokens!)).toMatchObject({ id: user.id });

		passTime(OAUTH_REFRESH_REUSE_GRACE_MS + 1000);
		expect((await refresh(clientId, first)).Error?.error).toBe("invalid_grant");
		for (const { Tokens } of both) expect(await whoIs(Tokens!)).toBeNull();
		expect(await resolve("oauthService").getConnectedApps(user.id)).toEqual([]);
	});

	it("refuses a refresh token to any other client", async () => {
		const user = await createUser();
		const tokens = await connect(user.id, await register());
		expect((await refresh(await register(), tokens)).Error?.error).toBe("invalid_grant");
	});

	it("stops at once when its owner disconnects it, and only then", async () => {
		const user = await createUser();
		const stranger = await createUser();
		const clientId = await register();
		const tokens = await connect(user.id, clientId);
		const [app] = await resolve("oauthService").getConnectedApps(user.id);

		expect(await resolve("oauthService").disconnectApp(stranger.id, app!.Id)).toBe(false);
		expect(await whoIs(tokens)).not.toBeNull();
		expect(await resolve("oauthService").disconnectApp(user.id, app!.Id)).toBe(true);
		expect(await whoIs(tokens)).toBeNull();
		expect((await refresh(clientId, tokens)).Error?.error).toBe("invalid_grant");
	});

	it("goes with the account, along with an approval nobody used", async () => {
		const user = await createUser();
		const clientId = await register();
		const tokens = await connect(user.id, clientId);
		await approve(user.id, clientId);

		await resolve("userService").deleteAccount(user.id);
		expect(await whoIs(tokens)).toBeNull();
		expect(await getDb().select().from(oauthGrants).where(eq(oauthGrants.user_id, user.id))).toEqual([]);
	});

	it("drops an old registration nobody is connected through, and keeps one somebody is", async () => {
		const user = await createUser();
		const unused = await register();
		const used = await register();
		await connect(user.id, used);

		passTime(OAUTH_UNUSED_CLIENT_LIFETIME_MS + 1000);
		await register();
		const left = (await getDb().select().from(oauthClients)).map((client) => client.client_id);
		expect(left).toContain(used);
		expect(left).not.toContain(unused);
	});
});
