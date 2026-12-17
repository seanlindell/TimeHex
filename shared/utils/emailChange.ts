/**
 * How long a pending email change waits for the new address to confirm it
 * (#319). Longer than a verification link's six hours, so a new work or
 * school mailbox has a working day to arrive; after it, the account keeps
 * its address and the owner asks again. The emails and the settings page
 * state it as `EMAIL_CHANGE_LIFETIME_TEXT`.
 */
export const EMAIL_CHANGE_LIFETIME_SECONDS = 24 * 60 * 60;
export const EMAIL_CHANGE_LIFETIME_TEXT = "24 hours";
