import type { AccountDeletionToken } from "~~/shared/types/repository/AccountDeletionToken";

export interface IAccountDeletionTokenRepository {

    getTokenByToken(token: string): Promise<AccountDeletionToken | null>;

    createToken(token: Omit<AccountDeletionToken, "id">): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;

    /**
     * Activate a previously inserted inactive token once the mail provider has
     * accepted delivery. Returns false when the row was already removed (for
     * example by a concurrent email change).
     */
    activateByToken(token: string): Promise<boolean>;

    /**
     * Delete the row holding exactly this token value. Used for housekeeping
     * when the email carrying an inactive token could not be sent.
     */
    deleteByToken(token: string): Promise<boolean>;
}
