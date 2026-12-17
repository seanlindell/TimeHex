/**
 * The password rule (#287, SEC-6), shared by every route that sets a password
 * (signup, the emailed reset, the in-app change) and by their forms, so a
 * refusal is visible before the round trip. The server is the authority.
 *
 * At least 8 characters, the floor NIST SP 800-63B sets for a password the
 * user chooses; no composition rules and no common-password list. The upper
 * bound only keeps hashing cheap: 1,024 characters is far past any password
 * manager's output. Existing shorter passwords keep working, because sign-in
 * never applies this rule.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 1024;

/**
 * Why `password` cannot be set, or null when it can. Takes `unknown`, because
 * a request body is whatever the client posted. Length counts code points, so
 * an emoji is one character, as the user sees it.
 */
export function passwordError(password: unknown): string | null {
	if (typeof password !== "string" || password.length === 0) {
		return "Password is required";
	}

	const length = Array.from(password).length;
	if (length < PASSWORD_MIN_LENGTH) {
		return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
	}
	if (length > PASSWORD_MAX_LENGTH) {
		return `Password must be at most ${PASSWORD_MAX_LENGTH} characters`;
	}
	return null;
}
