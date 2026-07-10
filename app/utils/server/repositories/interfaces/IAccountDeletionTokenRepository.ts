import type { AccountDeletionToken } from "~~/shared/types/repository/AccountDeletionToken";

export interface IAccountDeletionTokenRepository {

    getTokenByToken(token: string): Promise<AccountDeletionToken | null>;

    createToken(token: Omit<AccountDeletionToken, "id">): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;
}
