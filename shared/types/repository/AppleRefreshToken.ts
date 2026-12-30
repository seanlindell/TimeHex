/** One Sign in with Apple refresh token, as `apple_refresh_tokens` stores it. */
export type AppleRefreshToken = {
    id: number;
    user_id: number;
    /** The Apple client the token was issued to: a bundle ID or a Services ID. */
    client_id: string;
    /** The token encrypted by `sealSecret`, never the token itself. */
    sealed_token: string;
};
