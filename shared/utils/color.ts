/**
 * Bucket, tag and goal colors.
 *
 * These strings are rendered by dropping them straight into `color:` /
 * `border-color:`, and the iOS parser (`Color+Hex.swift`) reads them the same
 * way, so a value CSS cannot read is not an error the user sees — it is an
 * element that silently inherits someone else's color.
 *
 * CSS reads a `#` followed by 3, 4, 6 or 8 hex digits, but no color picker in
 * this app produces the alpha forms, and accepting everything CSS reads is how
 * a five-digit color reached the database in the first place (issue #162).
 * Writes are held to one format instead: `#rrggbb`, with shorthand expanded
 * rather than refused, so a legacy `#abc` still survives an edit.
 */
export const STORED_HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

const SHORTHAND_HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{3}$/;

/**
 * The `#rrggbb` form of a color, or null when it isn't one — surrounding
 * whitespace is dropped, shorthand is expanded, and the digits are lowercased
 * so one color has one stored spelling.
 */
export function normalizeHexColor(value: unknown): string | null {
	if (typeof value !== "string") return null;

	const trimmed = value.trim();

	if (STORED_HEX_COLOR_PATTERN.test(trimmed)) return trimmed.toLowerCase();

	if (SHORTHAND_HEX_COLOR_PATTERN.test(trimmed)) {
		const digits = trimmed.slice(1).toLowerCase();
		return "#" + [...digits].map((digit) => digit + digit).join("");
	}

	return null;
}

/**
 * A random `#rrggbb` for the catalog forms' "Random Color" button, lowercase.
 *
 * Padded to six digits: `(0x0f4a2b).toString(16)` is "f4a2b", and the forms
 * used to write exactly that, so roughly one color in sixteen came out too
 * short to be a color at all. The range is 0x1000000 rather than the 0xffffff
 * they used, which also puts white back in reach.
 */
export function randomHexColor(): string {
	return "#" + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, "0");
}
