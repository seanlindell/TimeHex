/**
 * Email canonicalization and format validation, shared by the server and the
 * web forms so signup, login, password reset, settings and OAuth matching all
 * agree on what counts as the same address and what shapes are accepted.
 *
 * The server is the authority: services and endpoints normalize and validate
 * every incoming address, and the web forms call the same helpers so a bad
 * address is visible before the round trip.
 *
 * Two conventions mirror `catalogValidation.ts`:
 * - **Everything takes `unknown`.** Request bodies are untrusted JSON, so
 *   nothing here assumes its argument is a string.
 * - **Normalize, then check.** Surrounding whitespace is stripped and letter
 *   case is folded so `Alice@Example.com ` and `alice@example.com` are one
 *   identity everywhere.
 */

/** Longest address accepted — RFC 5321's 254-character cap, within `varchar(255)`. */
export const EMAIL_MAX_LENGTH = 254;
const EMAIL_LOCAL_MAX_LENGTH = 64;
const EMAIL_LABEL_MAX_LENGTH = 63;

/**
 * Complete ECMAScript `String.prototype.trim()` character set (WhiteSpace +
 * LineTerminator), shared so PostgreSQL `btrim()` and JS `.trim()` strip the
 * exact same leading/trailing characters (including NBSP and BOM).
 */
export const JS_TRIM_CHARS =
	"\u0009\u000A\u000B\u000C\u000D\u0020\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF";

// Linear-time (non-backtracking) character checks for normalized local/domain parts.
// Local part allows RFC 5322 atext plus dots and Unicode letters/digits (RFC 6531);
// dot placement (no leading, trailing, or consecutive dots) is checked separately.
const LOCAL_PART_PATTERN = /^(?:[a-z0-9.!#$%&'*+/=?^_`{|}~-]|[\p{L}\p{N}])+$/u;
const DOMAIN_LABEL_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?$/u;
const ASCII_UPPER_PATTERN = /[A-Z]/g;
const WHITESPACE_PATTERN = /\s/;
const DIGITS_ONLY_PATTERN = /^\d+$/;

function hasControlChar(value: string): boolean {
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || code === 0x7f) return true;
	}
	return false;
}

/**
 * Canonical form of an email address for storage and lookup: trimmed of all
 * ECMAScript whitespace and ASCII case-folded (`A-Z` → `a-z`), or `""` for
 * anything that isn't a string.
 *
 * ASCII-only folding matches PostgreSQL's `lower(... COLLATE "C")` identically
 * across every OS/libc locale (including Alpine musl in Docker), avoiding
 * Unicode SpecialCasing divergences (such as Greek final sigma `ΟΣ` → `ος` in
 * JS vs `οσ` in PostgreSQL) and length-changing case mappings.
 */
export function normalizeEmail(value: unknown): string {
	return typeof value === "string"
		? value.trim().replace(ASCII_UPPER_PATTERN, (ch) => ch.toLowerCase())
		: "";
}

/**
 * True when two email values refer to the same canonical address (trimmed and
 * case-folded). Non-strings never match.
 */
export function sameEmail(a: unknown, b: unknown): boolean {
	return typeof a === "string" && typeof b === "string" && normalizeEmail(a) === normalizeEmail(b);
}

/**
 * Why this email can't be accepted, or `null` when it is valid.
 *
 * Returns `"Email is required"` for `null`, `undefined`, or blank strings;
 * `"Email must be 254 characters or fewer"` when over the length cap; and
 * `"Enter a valid email address"` for non-strings or malformed addresses.
 */
export function emailError(value: unknown): string | null {
	if (value == null) return "Email is required";
	if (typeof value !== "string") return "Enter a valid email address";

	const email = normalizeEmail(value);
	if (email.length === 0) return "Email is required";

	// Reject NUL, control characters (including CRLF header-injection), and
	// any internal whitespace.
	if (hasControlChar(email) || WHITESPACE_PATTERN.test(email)) {
		return "Enter a valid email address";
	}

	// Count Unicode code points (matching PostgreSQL's `varchar` length semantics).
	if ([...email].length > EMAIL_MAX_LENGTH) {
		return `Email must be ${EMAIL_MAX_LENGTH} characters or fewer`;
	}

	const at = email.indexOf("@");
	if (at <= 0 || at !== email.lastIndexOf("@")) {
		return "Enter a valid email address";
	}

	const local = email.slice(0, at);
	const domain = email.slice(at + 1);

	if (
		[...local].length > EMAIL_LOCAL_MAX_LENGTH
		|| local.startsWith(".")
		|| local.endsWith(".")
		|| local.includes("..")
		|| !LOCAL_PART_PATTERN.test(local)
	) {
		return "Enter a valid email address";
	}

	if (
		domain.length === 0
		|| domain.startsWith(".")
		|| domain.endsWith(".")
		|| domain.includes("..")
	) {
		return "Enter a valid email address";
	}

	const labels = domain.split(".");
	if (labels.length < 2) {
		return "Enter a valid email address";
	}

	for (const label of labels) {
		const length = [...label].length;
		if (length === 0 || length > EMAIL_LABEL_MAX_LENGTH || !DOMAIN_LABEL_PATTERN.test(label)) {
			return "Enter a valid email address";
		}
	}

	const tld = labels[labels.length - 1]!;
	if ([...tld].length < 2 || DIGITS_ONLY_PATTERN.test(tld)) {
		return "Enter a valid email address";
	}

	return null;
}

/** True when `value` is a valid email address after normalization. */
export function isValidEmail(value: unknown): boolean {
	return emailError(value) === null;
}
