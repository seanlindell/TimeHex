import { eq, lte } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { clientAuthorizationCodes } from "~~/shared/db/schema";
import type { IClientAuthorizationCodeRepository } from "./interfaces/IClientAuthorizationCodeRepository";
import type { ClientAuthorizationCode } from "~~/shared/types/repository/ClientAuthorizationCode";
import { hashOneTimeToken } from "./oneTimeToken";

export class ClientAuthorizationCodeRepository implements IClientAuthorizationCodeRepository {

    async insertCode(code: Omit<ClientAuthorizationCode, "id">): Promise<void> {
        await getDb()
            .insert(clientAuthorizationCodes)
            .values({ ...code, code: hashOneTimeToken(code.code) });
    }

    async consumeCode(code: string): Promise<ClientAuthorizationCode | null> {
        const rows = await getDb()
            .delete(clientAuthorizationCodes)
            .where(eq(clientAuthorizationCodes.code, hashOneTimeToken(code)))
            .returning();

        return rows[0] ?? null;
    }

    async deleteExpiredCodes(now: number): Promise<void> {
        await getDb()
            .delete(clientAuthorizationCodes)
            .where(lte(clientAuthorizationCodes.expires_at, now));
    }

    async deleteCodesByUserId(userId: number): Promise<void> {
        await getDb()
            .delete(clientAuthorizationCodes)
            .where(eq(clientAuthorizationCodes.user_id, userId));
    }
}
