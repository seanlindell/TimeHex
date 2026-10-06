/**
 * Text colour for something painted in a user-chosen colour.
 *
 * A bucket tile is filled with whatever hex the user picked, so the code and
 * name on it have to be black or white by contrast rather than a fixed colour.
 * The choice is WCAG relative luminance: white wins below the threshold where
 * white and black have equal contrast against the paint, black above it.
 *
 * It is true black, not the app's softer ink, on purpose. Black and white tie
 * at 4.58:1, so whichever wins always clears the 4.5:1 that small text needs,
 * for any colour at all; a softened black gives that guarantee away around
 * the threshold.
 */

const INK = "#000000";
const PAPER = "#ffffff";

function channel(hex: string): number {
	const value = parseInt(hex, 16) / 255;
	return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** The sRGB relative luminance of a `#rgb`, `#rrggbb` or `#rrggbbaa` colour; 0 for anything else. */
export function relativeLuminance(color: string | null | undefined): number {
	if (typeof color !== "string") return 0;

	let hex = color.trim().replace(/^#/, "");
	if (hex.length === 3 || hex.length === 4) hex = [...hex].map((digit) => digit + digit).join("");
	if (hex.length !== 6 && hex.length !== 8) return 0;

	return 0.2126 * channel(hex.slice(0, 2)) + 0.7152 * channel(hex.slice(2, 4)) + 0.0722 * channel(hex.slice(4, 6));
}

/**
 * Black or white, whichever reads better on `background`.
 *
 * Contrast is (L1 + 0.05) / (L2 + 0.05); black and white tie against a
 * background of luminance ~0.179, so that is the cut.
 */
export function textColorOn(background: string | null | undefined): string {
	return relativeLuminance(background) > 0.179 ? INK : PAPER;
}

/** Whether `textColorOn` picks the dark ink for this background. */
export function isLightColor(background: string | null | undefined): boolean {
	return relativeLuminance(background) > 0.179;
}
