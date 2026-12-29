/**
 * Said after an account is deleted when its Sign in with Apple token could not
 * be revoked (`AccountDeletionOutcome.AppleAccessRemains`). The iOS app shows
 * it as the server sends it. The steps are Apple's own
 * (https://support.apple.com/102571) and work without an Apple device.
 */
export const APPLE_ACCESS_REMAINS_MESSAGE = "Your account has been deleted. TimeHex may still be listed in your Apple Account. "
	+ "To remove it, sign in at account.apple.com, open Sign-In & Security, then Sign in with Apple, and choose TimeHex.";
