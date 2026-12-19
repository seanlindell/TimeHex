import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { hostedPlan } from "~/utils/pricing";

/** The pricing page (#123) restates the payment terms, so both have to say the same. */
function template(page: string): string {
	const source = readFileSync(resolve(__dirname, "../../app/pages", `${page}.vue`), "utf8");
	return source.split("<script")[0]!.replace(/\s+/g, " ");
}

describe("the pricing page", () => {
	it("shows a monthly figure that follows from the yearly price", () => {
		const yearly = Number(hostedPlan.price.slice(1));
		expect(hostedPlan.perMonth).toBe(`$${(yearly / 12).toFixed(2)}`);
	});

	it("uses the reseller and tax wording of the terms", () => {
		for (const page of ["pricing", "terms"]) {
			expect(template(page)).toMatch(/order process is conducted by our online reseller Paddle\.com/);
			expect(template(page)).toMatch(/any taxes are shown at checkout before you pay/);
		}
	});

	it("promises the refund the refund policy does", () => {
		expect(template("pricing")).toMatch(/within 30 days of a payment/);
		expect(template("refund")).toMatch(/within 30 days of a payment/);
	});
});
