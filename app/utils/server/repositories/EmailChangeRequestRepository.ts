import { and, eq, gt, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { hashOneTimeToken } from "./oneTimeToken";
import { emailChangeRequests } from "~~/shared/db/schema";
import type { IEmailChangeRequestRepository } from "./interfaces/IEmailChangeRequestRepository";
import type { EmailChangeRequest } from "~~/shared/types/repository/EmailChangeRequest";

export class EmailChangeRequestRepository implements IEmailChangeRequestRepository {

    async getActiveRequestByUserId(userId: number): Promise<EmailChangeRequest | null> {
        const result = await getDb()
            .select()
            .from(emailChangeRequests)
            .where(and(eq(emailChangeRequests.user_id, userId), eq(emailChangeRequests.active, true)));

        return result[0] ?? null;
    }

    async getRequestByToken(token: string): Promise<EmailChangeRequest | null> {
        const result = await getDb()
            .select()
            .from(emailChangeRequests)
            .where(and(eq(emailChangeRequests.token, hashOneTimeToken(token)), eq(emailChangeRequests.active, true)));

        return result[0] ?? null;
    }

    async getRequestByCancelToken(cancelToken: string): Promise<EmailChangeRequest | null> {
        const result = await getDb()
            .select()
            .from(emailChangeRequests)
            .where(and(eq(emailChangeRequests.cancel_token, hashOneTimeToken(cancelToken)), eq(emailChangeRequests.active, true)));

        return result[0] ?? null;
    }

    async createRequest(request: Omit<EmailChangeRequest, "id">): Promise<boolean> {
        await getDb()
            .insert(emailChangeRequests)
            .values({
                ...request,
                token: hashOneTimeToken(request.token),
                cancel_token: hashOneTimeToken(request.cancel_token),
                active: request.active ?? false,
            });

        return true;
    }

    async deleteRequestsByUserId(userId: number): Promise<boolean> {
        const deleted = await getDb()
            .delete(emailChangeRequests)
            .where(eq(emailChangeRequests.user_id, userId))
            .returning({ id: emailChangeRequests.id });

        return deleted.length > 0;
    }

    async consumeRequest(requestId: number, currentTime: number): Promise<boolean> {
        const deleted = await getDb()
            .delete(emailChangeRequests)
            .where(
                and(
                    eq(emailChangeRequests.id, requestId),
                    eq(emailChangeRequests.active, true),
                    gt(emailChangeRequests.expires_at, currentTime),
                ),
            )
            .returning({ id: emailChangeRequests.id });

        return deleted.length > 0;
    }

    async deleteByCancelToken(cancelToken: string): Promise<number | null> {
        const deleted = await getDb()
            .delete(emailChangeRequests)
            .where(and(eq(emailChangeRequests.cancel_token, hashOneTimeToken(cancelToken)), eq(emailChangeRequests.active, true)))
            .returning({ user_id: emailChangeRequests.user_id });

        return deleted[0]?.user_id ?? null;
    }

    async activateByToken(token: string): Promise<boolean> {
        const updated = await getDb()
            .update(emailChangeRequests)
            .set({ active: true })
            .where(and(eq(emailChangeRequests.token, hashOneTimeToken(token)), eq(emailChangeRequests.active, false)))
            .returning({ id: emailChangeRequests.id });

        return updated.length > 0;
    }

    async deleteByToken(token: string): Promise<boolean> {
        await getDb()
            .delete(emailChangeRequests)
            .where(eq(emailChangeRequests.token, hashOneTimeToken(token)));

        return true;
    }

    async deleteExpired(currentTime: number): Promise<boolean> {
        await getDb().execute(sql`
            DELETE FROM email_change_requests
            WHERE id IN (
                SELECT id FROM email_change_requests
                WHERE expires_at <= ${currentTime}
                ORDER BY id ASC
                LIMIT 100
                FOR UPDATE SKIP LOCKED
            )
        `);

        return true;
    }
}
