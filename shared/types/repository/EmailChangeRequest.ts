/** A pending email change (#319), as `email_change_requests` stores it. */
export type EmailChangeRequest = {
    id: number;
    user_id: number;
    /** The address the account had when the change was asked for, normalized. */
    old_email: string;
    /** The address that has to confirm the change, normalized. */
    new_email: string;
    /**
     * The confirmation and cancellation tokens' SHA-256 digests (hex) when
     * read back. Repository methods take the tokens themselves and hash them
     * (`hashOneTimeToken`), `createRequest` too.
     */
    token: string;
    cancel_token: string;
    expires_at: number;
    active?: boolean;
};
