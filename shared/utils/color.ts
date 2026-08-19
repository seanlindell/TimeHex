/**
 * Bucket, tag and goal colors.
 *
 * These strings are stored free-form and rendered by dropping them straight
 * into `color:` / `border-color:`, so "valid" here means "valid to CSS": a `#`
 * followed by 3, 4, 6 or 8 hex digits. The iOS parser (`Color+Hex.swift`)
 * accepts exactly the same set, and CSS and the app both ignore anything else —
 * an invalid color is not an error the user sees, it is an element that
 * silently inherits someone else's color.
 */
export const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function isHexColor(value: unknown): value is string {
	return typeof value === "string" && HEX_COLOR_PATTERN.test(value);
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
