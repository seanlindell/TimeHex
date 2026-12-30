import { describe, expect, it } from "vitest";
import getGradientColor from "../../app/utils/getGradientColor";

describe("getGradientColor", () => {
	it("runs from red through orange, yellow and green to cyan", () => {
		expect([0, 25, 50, 75, 100].map((value) => getGradientColor(value))).toEqual(["#ff0000", "#ffa500", "#ffff00", "#00ff00", "#2dedff"]);
		expect(getGradientColor(62.5)).toBe("#80ff00");
	});

	it("clamps what lies outside 0 to 100", () => {
		expect(getGradientColor(-5)).toBe(getGradientColor(0));
		expect(getGradientColor(140)).toBe(getGradientColor(100));
	});
});
