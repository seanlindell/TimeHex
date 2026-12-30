/** Black or white, whichever reads better on a colour the user picked (WCAG relative luminance). */
export function inkOn(color: string): "#000000" | "#ffffff" {
	// The forms `isHexColor` displays; the alpha digits of an old row are left out.
	const match = /^#(?:([0-9a-f]{3})[0-9a-f]?|([0-9a-f]{6})(?:[0-9a-f]{2})?)$/i.exec(color.trim());
	const hex = match?.[1] ?? match?.[2];
	if (!hex) return "#ffffff";
	const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
	const [r, g, b] = [0, 2, 4].map((i) => {
		const channel = parseInt(full.slice(i, i + 2), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? "#ffffff" : "#000000";
}
