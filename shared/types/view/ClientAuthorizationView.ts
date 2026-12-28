/** `POST /api/auth/clientauthorize`: the one-time code the approving page hands to the client. */
export type ClientAuthorizationView = {
    Code: string;
    /** Epoch ms after which the code can no longer be exchanged. */
    ExpiresAt: number;
};
