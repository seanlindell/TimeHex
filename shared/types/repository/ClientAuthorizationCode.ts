export type ClientAuthorizationCode = {
    id: number;
    user_id: number;
    /** `hashOneTimeToken` digest of the code; the repository hashes at its boundary. */
    code: string;
    code_challenge: string;
    client_name: string;
    session_version: number;
    expires_at: number;
};
