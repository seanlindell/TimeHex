import type { AppleRefreshToken } from "~~/shared/types/repository/AppleRefreshToken";

/**
 * The encrypted Sign in with Apple refresh tokens. Callers take the account's
 * `lockUserAuthTokens` lock first, so a token is never saved for an account
 * that is being unlinked or deleted.
 */
export interface IAppleRefreshTokenRepository {

    /** Save the account's token for one Apple client, replacing its earlier one. */
    upsertToken(token: Omit<AppleRefreshToken, "id">): Promise<void>;

    /** Delete every token the account has and return what was deleted. */
    takeTokensByUserId(userId: number): Promise<AppleRefreshToken[]>;

    /** Delete the account's tokens unless it still has an Apple ID linked. */
    deleteTokensIfAppleUnlinked(userId: number): Promise<void>;
}
