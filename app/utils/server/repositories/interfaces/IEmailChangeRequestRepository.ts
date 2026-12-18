import type { EmailChangeRequest } from "~~/shared/types/repository/EmailChangeRequest";

/**
 * Pending email changes (#319). Every method that takes a token takes the
 * token itself and hashes it (`hashOneTimeToken`); the table holds digests.
 * Callers that write take the account's `lockUserAuthTokens` lock first, the
 * order every token table is written in.
 */
export interface IEmailChangeRequestRepository {

    /** The account's active request, expired or not, or null. */
    getActiveRequestByUserId(userId: number): Promise<EmailChangeRequest | null>;

    /** The active request this confirmation token belongs to, or null. */
    getRequestByToken(token: string): Promise<EmailChangeRequest | null>;

    /** The active request this cancellation token belongs to, or null. */
    getRequestByCancelToken(cancelToken: string): Promise<EmailChangeRequest | null>;

    /**
     * Insert a request, inactive unless `active` says otherwise. The account
     * may hold only one: delete its earlier one first (`deleteRequestsByUserId`).
     */
    createRequest(request: Omit<EmailChangeRequest, "id">): Promise<boolean>;

    /** Delete the account's request, active or not. True when there was one. */
    deleteRequestsByUserId(userId: number): Promise<boolean>;

    /**
     * Delete one active, unexpired request, as the act of confirming it.
     * False when it is gone already (confirmed, cancelled, replaced or expired
     * since it was read), so a caller inside a transaction can refuse.
     */
    consumeRequest(requestId: number, currentTime: number): Promise<boolean>;

    /**
     * Delete the active request this cancellation token belongs to, expired
     * or not. Returns the account it belonged to, or null when there was none.
     */
    deleteByCancelToken(cancelToken: string): Promise<number | null>;

    /**
     * Activate the request once the confirmation email has been accepted for
     * delivery. False when the row is gone (replaced or cancelled meanwhile).
     */
    activateByToken(token: string): Promise<boolean>;

    /** Delete the row holding this confirmation token, active or not. */
    deleteByToken(token: string): Promise<boolean>;

    /** Housekeeping: delete up to 100 expired requests, skipping locked rows. */
    deleteExpired(currentTime: number): Promise<boolean>;
}
