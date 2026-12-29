import { describe, expect, it } from "vitest";
import { inkOn } from "../../app/utils/inkOn";

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe("inkOn", () => {
	it("reads at 4.5:1 or better on every colour", () => {
		const steps = ["00", "33", "66", "80", "99", "cc", "ff"];
		for (const r of steps) for (const g of steps) for (const b of steps) {
			const fill = `#${r}${g}${b}`;
			const [light, dark] = [luminance(fill), luminance(inkOn(fill))].sort((x, y) => y - x) as [number, number];
			expect((light + 0.05) / (dark + 0.05), fill).toBeGreaterThanOrEqual(4.5);
		}
	});

	it("reads short and alpha hex forms, and falls back to white", () => {
		expect(inkOn("#ff0")).toBe("#000000");
		expect(inkOn("#ffff")).toBe("#000000");
		expect(inkOn("#000f")).toBe("#ffffff");
		expect(inkOn("#ffff00cc")).toBe("#000000");
		expect(inkOn("rebeccapurple")).toBe("#ffffff");
	});
});
