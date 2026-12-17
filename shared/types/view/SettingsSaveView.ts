/** What a successful `POST /api/user/settings` tells the settings page. */
export type SettingsSaveView = {
    /**
     * True when the save moved the account to a new address and a
     * verification email went out to it (#287, ACC-9). False when the
     * address did not change, email is not configured, the send failed or
     * the verification-email limit was spent; the user can resend from
     * settings.
     */
    VerificationEmailSent: boolean;
};
