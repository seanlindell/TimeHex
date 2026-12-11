import { unverifiedAccountMessage } from "./providerSignIn";

/**
 * Fixed error codes carried by `?error=` on `/login` and `?autherror=` on
 * `/settings` after OAuth redirects (SEC2-11). Pages look up codes here and
 * ignore unknown values so arbitrary query text can never be spoofed into a
 * TimeHex alert.
 */
export const LOGIN_ERROR_MESSAGES = {
	apple_oauth_failed: "Sign in with Apple failed. Please try again.",
	google_oauth_failed: "Sign in with Google failed. Please try again.",
	signups_disabled: "Not accepting signups right now.",
	apple_email_missing: "Apple did not provide an email for this account.",
	apple_unverified_account: unverifiedAccountMessage("Apple", true),
	google_unverified_account: unverifiedAccountMessage("Google", true),
	apple_link_expired: "Apple link attempt expired, please try again.",
	google_link_expired: "Google link attempt expired, please try again.",
} as const;

export type LoginErrorCode = keyof typeof LOGIN_ERROR_MESSAGES;

export const SETTINGS_AUTH_ERROR_MESSAGES = {
	apple_not_configured: "Apple sign-in is not configured.",
	apple_link_expired: "Apple link attempt expired, please try again.",
	apple_link_cancelled: "Apple link attempt cancelled.",
	google_not_configured: "Google sign-in is not configured.",
	google_link_failed: "Google link could not be started.",
	google_link_expired: "Google link attempt expired, please try again.",
	account_suspended: "This account is suspended.",
	link_conflict: "This sign-in method cannot be linked.",
} as const;

export type SettingsAuthErrorCode = keyof typeof SETTINGS_AUTH_ERROR_MESSAGES;

function lookupMessage<T extends Record<string, string>>(map: T, raw: unknown): string | null {
	if (typeof raw !== "string") return null;
	if (!Object.prototype.hasOwnProperty.call(map, raw)) return null;
	return map[raw as keyof T] ?? null;
}

export function resolveLoginError(raw: unknown): string | null {
	return lookupMessage(LOGIN_ERROR_MESSAGES, raw);
}

export function resolveSettingsAuthError(raw: unknown): string | null {
	return lookupMessage(SETTINGS_AUTH_ERROR_MESSAGES, raw);
}
