import { describe, expect, it } from "vitest";
import getGradientColor, { scoreColor } from "../../app/utils/getGradientColor";

/** WCAG contrast of a hex colour against white. */
function onWhite(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((start) => {
		const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
		return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	});
	return 1.05 / (0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05);
}

describe("getGradientColor", () => {
	it("keeps the bright colours for a dark background", () => {
		expect([0, 25, 50, 75, 100].map((value) => getGradientColor(value))).toEqual(["#ff0000", "#ffa500", "#ffff00", "#00ff00", "#2dedff"]);
		expect(getGradientColor(62.5)).toBe("#80ff00");
	});

	it("stays at 3:1 or better on white over the whole range", () => {
		for (let value = 0; value <= 100; value++) {
			expect(onWhite(getGradientColor(value, "light")), `${value}%`).toBeGreaterThanOrEqual(3);
		}
	});

	it("clamps what lies outside 0 to 100", () => {
		expect(getGradientColor(-5)).toBe(getGradientColor(0));
		expect(getGradientColor(140, "light")).toBe(getGradientColor(100, "light"));
	});

	it("gives a style both colours, for the stylesheet to choose from", () => {
		expect(scoreColor(100)).toBe("color-mix(in srgb, #0891b2 var(--th-score-light), #2dedff)");
	});
});
