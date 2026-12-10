import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import sanitizeCssColor from "~/utils/sanitizeCssColor";

describe("sanitizeCssColor (SEC2-10)", () => {
	it("accepts valid hex, functional rgb/hsl, and named CSS colors", () => {
		expect(sanitizeCssColor("#3b82f6")).toBe("#3b82f6");
		expect(sanitizeCssColor("#abc")).toBe("#abc");
		expect(sanitizeCssColor(" #3b82f680 ")).toBe("#3b82f680");
		expect(sanitizeCssColor("rgb(84, 112, 198)")).toBe("rgb(84, 112, 198)");
		expect(sanitizeCssColor("rgba(84, 112, 198, 0.5)")).toBe("rgba(84, 112, 198, 0.5)");
		expect(sanitizeCssColor("hsl(210 50% 40% / 80%)")).toBe("hsl(210 50% 40% / 80%)");
		expect(sanitizeCssColor("rebeccapurple")).toBe("rebeccapurple");
	});

	it("rejects HTML/attribute breakouts, CSS property injections, and non-strings", () => {
		for (const bad of [
			'"><img src=x onerror=alert(1)>',
			"red;background-image:url(https://attacker.example/p)",
			"url(javascript:alert(1))",
			"expression(alert(1))",
			"#12345",
			"",
			null,
			undefined,
			123,
		]) {
			expect(sanitizeCssColor(bad)).toBe("transparent");
		}
	});

	it("ensures ECharts tooltips escape p.color and verifyemail encodes token", () => {
		for (const relPath of [
			"app/components/charts/DurationDonutChart.vue",
			"app/components/charts/DurationBarChart.vue",
		]) {
			const source = readFileSync(resolve(__dirname, "../..", relPath), "utf8");
			expect(source).not.toContain("background:${p.color}");
			expect(source).toContain("escapeHtml(sanitizeCssColor(p.color))");
		}

		const verifyEmailSource = readFileSync(resolve(__dirname, "../../app/pages/verifyemail.vue"), "utf8");
		expect(verifyEmailSource).not.toContain("?token=${");
		expect(verifyEmailSource).toContain("query: { token }");
	});
});
