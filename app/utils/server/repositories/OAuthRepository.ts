import { and, desc, eq, gt, lt, lte, notExists, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { oauthAuthorizationCodes, oauthClients, oauthGrants, oauthTokens, users } from "~~/shared/db/schema";
import type { OAuthAuthorizationCode, OAuthClient, OAuthGrant } from "~~/shared/types/repository/OAuth";
import type { ApiKeyAuth } from "./interfaces/IApiKeyRepository";
import type {
	IOAuthRepository,
	NewOAuthToken,
	OAuthGrantWithClient,
	OAuthRefreshTokenRow,
} from "./interfaces/IOAuthRepository";
import { hashOneTimeToken } from "./oneTimeToken";

export class OAuthRepository implements IOAuthRepository {

	async insertClient(client: Omit<OAuthClient, "id">): Promise<void> {
		await getDb().insert(oauthClients).values(client);
	}

	async getClientByClientId(clientId: string): Promise<OAuthClient | null> {
		const rows = await getDb().select().from(oauthClients).where(eq(oauthClients.client_id, clientId));
		return rows[0] ?? null;
	}

	async touchClient(id: number, now: number): Promise<void> {
		await getDb().update(oauthClients).set({ last_used_at: now }).where(eq(oauthClients.id, id));
	}

	async deleteUnusedClients(cutoff: number): Promise<void> {
		await getDb()
			.delete(oauthClients)
			.where(and(
				lt(oauthClients.last_used_at, cutoff),
				notExists(getDb().select({ id: oauthGrants.id }).from(oauthGrants).where(eq(oauthGrants.oauth_client_id, oauthClients.id))),
			));
	}

	async insertCode(code: Omit<OAuthAuthorizationCode, "id">): Promise<void> {
		await getDb().insert(oauthAuthorizationCodes).values({ ...code, code: hashOneTimeToken(code.code) });
	}

	async consumeCode(code: string): Promise<OAuthAuthorizationCode | null> {
		const rows = await getDb()
			.delete(oauthAuthorizationCodes)
			.where(eq(oauthAuthorizationCodes.code, hashOneTimeToken(code)))
			.returning();
		return rows[0] ?? null;
	}

	async deleteExpiredCodes(now: number): Promise<void> {
		await getDb().delete(oauthAuthorizationCodes).where(lte(oauthAuthorizationCodes.expires_at, now));
	}

	async upsertGrant(grant: Omit<OAuthGrant, "id">, sessionVersion: number): Promise<number | null> {
		const inserted = await getDb().execute<{ id: number }>(sql`
			INSERT INTO ${oauthGrants} (user_id, oauth_client_id, permission, created_at, last_used_at)
			SELECT ${users.id}, ${grant.oauth_client_id}, ${grant.permission}, ${grant.created_at}, ${grant.last_used_at}
			FROM ${users}
			WHERE ${users.id} = ${grant.user_id} AND ${users.session_version} = ${sessionVersion}
			FOR SHARE
			ON CONFLICT (user_id, oauth_client_id) DO UPDATE
			SET permission = EXCLUDED.permission, created_at = EXCLUDED.created_at, last_used_at = EXCLUDED.last_used_at
			RETURNING id
		`);
		return inserted.rows[0]?.id ?? null;
	}

	async touchGrant(grantId: number, now: number): Promise<void> {
		await getDb().update(oauthGrants).set({ last_used_at: now }).where(eq(oauthGrants.id, grantId));
	}

	async getGrantsByUserId(userId: number): Promise<OAuthGrantWithClient[]> {
		const rows = await getDb()
			.select({ grant: oauthGrants, client_name: oauthClients.name })
			.from(oauthGrants)
			.innerJoin(oauthClients, eq(oauthGrants.oauth_client_id, oauthClients.id))
			.where(eq(oauthGrants.user_id, userId))
			.orderBy(desc(oauthGrants.created_at));
		return rows.map((row) => ({ ...row.grant, client_name: row.client_name }));
	}

	async deleteGrant(grantId: number, userId: number): Promise<boolean> {
		const deleted = await getDb()
			.delete(oauthGrants)
			.where(and(eq(oauthGrants.id, grantId), eq(oauthGrants.user_id, userId)))
			.returning({ id: oauthGrants.id });
		return deleted.length > 0;
	}

	async deleteGrantById(grantId: number): Promise<void> {
		await getDb().delete(oauthGrants).where(eq(oauthGrants.id, grantId));
	}

	async deleteAllByUserId(userId: number): Promise<void> {
		await getDb().delete(oauthAuthorizationCodes).where(eq(oauthAuthorizationCodes.user_id, userId));
		await getDb().delete(oauthGrants).where(eq(oauthGrants.user_id, userId));
	}

	async insertTokens(grantId: number, tokens: NewOAuthToken[]): Promise<void> {
		await getDb().insert(oauthTokens).values(tokens.map(({ token, kind, expires_at }) => ({
			oauth_grant_id: grantId,
			kind,
			token_hash: hashOneTimeToken(token),
			expires_at,
		})));
	}

	async deleteTokensByGrantId(grantId: number): Promise<void> {
		await getDb().delete(oauthTokens).where(eq(oauthTokens.oauth_grant_id, grantId));
	}

	async deleteExpiredTokens(now: number): Promise<void> {
		await getDb().delete(oauthTokens).where(lte(oauthTokens.expires_at, now));
	}

	async getRefreshTokenForUpdate(token: string): Promise<OAuthRefreshTokenRow | null> {
		const rows = await getDb()
			.select({ token: oauthTokens, oauth_client_id: oauthGrants.oauth_client_id, permission: oauthGrants.permission })
			.from(oauthTokens)
			.innerJoin(oauthGrants, eq(oauthTokens.oauth_grant_id, oauthGrants.id))
			.where(and(eq(oauthTokens.token_hash, hashOneTimeToken(token)), eq(oauthTokens.kind, "refresh")))
			.for("update");
		const row = rows[0];
		return row == null ? null : { ...row.token, oauth_client_id: row.oauth_client_id, permission: row.permission };
	}

	async markTokenUsed(tokenId: number, now: number): Promise<void> {
		await getDb().update(oauthTokens).set({ used_at: now }).where(eq(oauthTokens.id, tokenId));
	}

	async getAuthByAccessToken(token: string, now: number): Promise<ApiKeyAuth | null> {
		const rows = await getDb()
			.select({
				id: users.id,
				name: users.username,
				email: users.email,
				emailVerified: users.email_verified,
				permission: oauthGrants.permission,
				suspendedUntil: users.suspended_until,
			})
			.from(oauthTokens)
			.innerJoin(oauthGrants, eq(oauthTokens.oauth_grant_id, oauthGrants.id))
			.innerJoin(users, eq(oauthGrants.user_id, users.id))
			.where(and(
				eq(oauthTokens.token_hash, hashOneTimeToken(token)),
				eq(oauthTokens.kind, "access"),
				gt(oauthTokens.expires_at, now),
			));
		return rows[0] ?? null;
	}
}
