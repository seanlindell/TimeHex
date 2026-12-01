import type { AccountDeletionToken } from "~~/shared/types/repository/AccountDeletionToken";

export interface IAccountDeletionTokenRepository {

    getTokenByToken(token: string): Promise<AccountDeletionToken | null>;

    createToken(token: Omit<AccountDeletionToken, "id">): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;

    /**
     * Delete the row holding exactly this token value. Used when the email
     * carrying it could not be sent, so no link the user never received is
     * left live.
     */
    deleteByToken(token: string): Promise<boolean>;
}
