import { describe, it, expect, afterEach, vi } from "vitest";
import { isHexColor, randomHexColor } from "~~/shared/utils/color";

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

describe("isHexColor", () => {
	it("accepts the CSS hex forms, in either case", () => {
		expect(isHexColor("#fff")).toBe(true);
		expect(isHexColor("#FFFF")).toBe(true);
		expect(isHexColor("#4f46e5")).toBe(true);
		expect(isHexColor("#4F46E580")).toBe(true);
	});

	it("rejects anything CSS would ignore", () => {
		expect(isHexColor("#f4a2b")).toBe(false);   // the old five-digit bug
		expect(isHexColor("#fffff f")).toBe(false);
		expect(isHexColor("4f46e5")).toBe(false);   // no "#": not a CSS color
		expect(isHexColor("#gggggg")).toBe(false);
		expect(isHexColor(" #ffffff ")).toBe(false);
		expect(isHexColor("rebeccapurple")).toBe(false);
		expect(isHexColor("")).toBe(false);
		expect(isHexColor(undefined)).toBe(false);
		expect(isHexColor(null)).toBe(false);
		expect(isHexColor(0xffffff)).toBe(false);
	});
});
