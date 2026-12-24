import type { ClientAuthorizationCode } from "~~/shared/types/repository/ClientAuthorizationCode";

/**
 * Codes from the "connect a client" flow. Methods take and return the code
 * itself; the repository stores and looks up its `hashOneTimeToken` digest.
 */
export interface IClientAuthorizationCodeRepository {

    insertCode(code: Omit<ClientAuthorizationCode, "id">): Promise<void>;

    /**
     * Deletes the code and returns what it was issued for, or null when no
     * such code exists. Deleting and reading in one statement is what makes a
     * code single-use when two exchanges race.
     */
    consumeCode(code: string): Promise<ClientAuthorizationCode | null>;

    deleteExpiredCodes(now: number): Promise<void>;

    deleteCodesByUserId(userId: number): Promise<void>;
}
