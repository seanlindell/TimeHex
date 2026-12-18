/** What a successful `POST /api/user/settings` tells the settings page. */
export type SettingsSaveView = {
    /**
     * The address a confirmation link was just sent to (#319): the change
     * takes effect when that link is followed, and the account keeps its
     * current address until then. Null when the save asked for no change,
     * or on an instance without email, where a change applies at once.
     */
    PendingEmail: string | null;
};
