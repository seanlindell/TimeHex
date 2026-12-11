export type AccountDeletionToken = {
    id: number;
    user_id: number;
    /**
     * The token's SHA-256 digest (hex) when read back. Repository methods take
     * the token itself and hash it (`hashOneTimeToken`), `createToken` too.
     */
    token: string;
    expires_at: number;
    active?: boolean;
};
