import { describe, it, expect, afterEach, vi } from "vitest";
import { normalizeHexColor, randomHexColor } from "~~/shared/utils/color";

describe("randomHexColor", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	function withRandom(value: number): string {
		vi.spyOn(Math, "random").mockReturnValue(value);
		return randomHexColor();
	}

	// The bug this helper exists for: an unpadded toString(16) drops leading
	// zeros, so the low sixteenth of the range came out five digits or fewer.
	it("pads small values to six digits", () => {
		expect(withRandom(0)).toBe("#000000");
		expect(withRandom(0x0f4a2b / 0x1000000)).toBe("#0f4a2b");
		expect(withRandom(0x000001 / 0x1000000)).toBe("#000001");
	});

	it("returns the expected color for a mid-range value", () => {
		expect(withRandom(0.5)).toBe("#800000");
		expect(withRandom(0x7fdc31 / 0x1000000)).toBe("#7fdc31");
	});

	// Math.random() never returns 1, so the highest reachable draw is the one
	// just below it — which has to be white rather than a seven-digit overflow.
	it("returns white for the highest value and never overflows", () => {
		expect(withRandom(0xffffff / 0x1000000)).toBe("#ffffff");
		expect(withRandom(1 - Number.EPSILON / 2)).toBe("#ffffff");
	});

	it("is always a valid six-digit hex color", () => {
		for (let i = 0; i < 500; i++) {
			expect(randomHexColor()).toMatch(/^#[0-9a-f]{6}$/);
		}
	});
});

describe("normalizeHexColor", () => {
	it("returns a six-digit color unchanged apart from its case and padding", () => {
		expect(normalizeHexColor("#4f46e5")).toBe("#4f46e5");
		expect(normalizeHexColor("#4F46E5")).toBe("#4f46e5");
		expect(normalizeHexColor("  #4f46e5\n")).toBe("#4f46e5");
	});

	// Shorthand is expanded rather than refused: `#abc` is a color CSS reads
	// perfectly well, and rows hold it, so an edit must not strand them.
	it("expands shorthand", () => {
		expect(normalizeHexColor("#abc")).toBe("#aabbcc");
		expect(normalizeHexColor("#ABC")).toBe("#aabbcc");
	});

	// The forms CSS reads but no picker produces, and the five-digit bug.
	it.each(["#f4a2b", "#abcd", "#4f46e580", "4f46e5", "#gggggg", "red", "", "  ", undefined, null, 0xffffff])(
		"returns null for %s",
		(value) => {
			expect(normalizeHexColor(value)).toBeNull();
		},
	);
});
