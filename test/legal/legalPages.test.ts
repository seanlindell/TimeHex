import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { legalPages } from "~/utils/legal";

/**
 * The legal pages (#124) are what Paddle's domain review reads. These guard the
 * two properties a later edit could break without anything else noticing.
 */

function pageSource(route: string): string {
	return readFileSync(resolve(__dirname, "../../app/pages", `${route.slice(1)}.vue`), "utf8");
}

describe("the legal pages", () => {
	it.each(legalPages.map((page) => page.to))("%s is public", (route) => {
		const source = pageSource(route);
		// `block-guest-route` sends a signed-in user away and the default
		// layout's header sends a guest to /login; neither may apply here.
		expect(source).not.toMatch(/middleware:/);
		expect(source).toMatch(/layout:\s*"auth"/);
	});

	it("keeps the refund guarantee unconditional", () => {
		// Paddle rejects a refund policy with any qualifier, so the template
		// must not grow one. Comments are stripped: the page explains the rule.
		const template = pageSource("/refund").split("<script")[0]!.replace(/<!--[\s\S]*?-->/g, "");
		expect(template).toMatch(/30 days/);
		for (const qualifier of [
			/\bexcept/i,
			/\bexclud/i,
			/\bminus\b/i,
			/\bless\b/i,
			/\bfees?\b/i,
			/subject to/i,
			/\bunless\b/i,
			/provided that/i,
			/\bat our discretion/i,
			/\bpartial/i,
			/\bpro-?rat/i,
			/\busage\b/i,
			/\bfirst\b/i,
			/\bonly\b/i,
		]) {
			expect(template, `refund page contains ${qualifier}`).not.toMatch(qualifier);
		}
	});
});
