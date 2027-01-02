import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_LEGAL_QUERY, isAppLegalQuery, legalPages, legalPageTarget } from "~/utils/legal";

/**
 * The legal pages (#124) are what Paddle's domain review reads, and their app
 * view (`?app=1`, #401) is what the iOS and Android apps open. These guard the
 * properties a later edit could break without anything else noticing.
 */

function pageSource(route: string): string {
	return readFileSync(resolve(__dirname, "../../app/pages", `${route.slice(1)}.vue`), "utf8");
}

function pageTemplate(route: string): string {
	return pageSource(route).split("<script")[0]!.replace(/<!--[\s\S]*?-->/g, "");
}

describe("the legal pages", () => {
	it.each(legalPages.map((page) => page.to))("%s is public", (route) => {
		const source = pageSource(route);
		// `block-guest-route` sends a signed-in user away and the default
		// layout's header sends a guest to /login; neither may apply here.
		expect(source).not.toMatch(/middleware:/);
		expect(source).toMatch(/layout:\s*"auth"/);
	});

	it.each(legalPages.map((page) => page.to))("%s preserves app view on every NuxtLink", (route) => {
		// Every internal link between legal pages must go through `legalLink(...)`
		// so `?app=1` is never dropped when navigating from one policy to another.
		const template = pageTemplate(route);
		const links = [...template.matchAll(/<NuxtLink\b[^>]*>/g)].map((match) => match[0]);
		for (const tag of links) {
			expect(tag).toMatch(/:to="legalLink\('\/[^']+'\)"/);
		}
	});

	it("keeps the refund guarantee unconditional", () => {
		// Paddle rejects a refund policy with any qualifier, so the template
		// must not grow one. Comments are stripped: the page explains the rule.
		const template = pageTemplate("/refund");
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

	it("states that the browser extension follows Chrome's Limited Use rules", () => {
		// The Chrome Web Store requires this statement on the extension's website.
		const privacy = pageTemplate("/privacy").replace(/\s+/g, " ");
		expect(privacy).toContain("complies with the Chrome Web Store User Data Policy, including the Limited Use requirements");
	});

	it("covers both mobile apps and keeps the Play Console account deletion anchor", () => {
		const privacy = pageTemplate("/privacy");
		expect(privacy).toContain('id="privacy-delete"');
		expect(privacy).toMatch(/iOS/);
		expect(privacy).toMatch(/Android/);
		expect(privacy).toMatch(/Android Keystore/);

		const terms = pageTemplate("/terms");
		expect(terms).toMatch(/iOS/);
		expect(terms).toMatch(/Android/);
	});
});

describe("the app legal view helpers", () => {
	it("recognizes ?app=1 only", () => {
		expect(isAppLegalQuery("1")).toBe(true);
		expect(isAppLegalQuery(["0", "1"])).toBe(true);
		expect(isAppLegalQuery("0")).toBe(false);
		expect(isAppLegalQuery("true")).toBe(false);
		expect(isAppLegalQuery(undefined)).toBe(false);
		expect(isAppLegalQuery(null)).toBe(false);
	});

	it("keeps plain paths for website visitors and attaches ?app=1 in app view", () => {
		expect(legalPageTarget("/privacy", false)).toBe("/privacy");
		expect(legalPageTarget("/privacy", true)).toEqual({ path: "/privacy", query: APP_LEGAL_QUERY });
	});
});
