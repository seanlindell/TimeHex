import { describe, expect, it } from "vitest";
import { matchesTriggerUrl, normalizeUrlPatternValue, parseWebUrl, UrlPatternError } from "~~/shared/triggers/match";
import type { TriggerUrlMatch, UrlPattern } from "~~/shared/triggers/definition";

function only(pattern: UrlPattern, exclude: UrlPattern[] = []): TriggerUrlMatch {
	return { include: [pattern], exclude };
}

describe("normalizeUrlPatternValue", () => {
	it.each([
		["YouTube.com", "youtube.com"],
		["https://www.youtube.com/watch?v=1", "www.youtube.com"],
		["*.reddit.com", "reddit.com"],
		["example.com.", "example.com"],
		["localhost:3000", "localhost"],
		["bücher.de", "xn--bcher-kva.de"],
	])("reads the domain %s as %s", (input, expected) => {
		expect(normalizeUrlPatternValue("domain", input)).toBe(expected);
	});

	it.each(["a b", "foo@bar.com", "", "   ", "http://"])("refuses %j as a domain", (input) => {
		expect(() => normalizeUrlPatternValue("domain", input)).toThrow(UrlPatternError);
	});

	it("keeps other kinds as typed, trimmed", () => {
		expect(normalizeUrlPatternValue("prefix", "  https://Example.com/A  ")).toBe("https://Example.com/A");
	});

	it("bounds the length", () => {
		expect(() => normalizeUrlPatternValue("contains", "x".repeat(501))).toThrow(UrlPatternError);
	});
});

describe("matchesTriggerUrl", () => {
	it("matches a domain and its subdomains, not lookalikes", () => {
		const youtube = only({ kind: "domain", value: "youtube.com" });
		expect(matchesTriggerUrl(youtube, "https://youtube.com/")).toBe(true);
		expect(matchesTriggerUrl(youtube, "https://m.youtube.com/watch")).toBe(true);
		expect(matchesTriggerUrl(youtube, "https://notyoutube.com/")).toBe(false);
		expect(matchesTriggerUrl(youtube, "https://youtube.com.evil.example/")).toBe(false);
		expect(matchesTriggerUrl(youtube, "https://evil.example/?q=youtube.com")).toBe(false);
	});

	it("compares prefixes and substrings ignoring case", () => {
		expect(matchesTriggerUrl(only({ kind: "prefix", value: "https://GitHub.com/org" }), "https://github.com/ORG/repo")).toBe(true);
		expect(matchesTriggerUrl(only({ kind: "prefix", value: "https://github.com/org" }), "https://gist.github.com/org")).toBe(false);
		expect(matchesTriggerUrl(only({ kind: "contains", value: "WATCH?v=" }), "https://youtube.com/watch?v=1")).toBe(true);
	});

	it("matches wildcards against the whole address, with or without a scheme", () => {
		const subreddits = only({ kind: "wildcard", value: "*.reddit.com/r/*" });
		expect(matchesTriggerUrl(subreddits, "https://www.reddit.com/r/all")).toBe(true);
		expect(matchesTriggerUrl(subreddits, "https://reddit.com/r/all")).toBe(false);
		expect(matchesTriggerUrl(subreddits, "https://www.reddit.com/user/x")).toBe(false);

		const withScheme = only({ kind: "wildcard", value: "https://*.example.com/*" });
		expect(matchesTriggerUrl(withScheme, "https://a.example.com/x")).toBe(true);
		expect(matchesTriggerUrl(withScheme, "http://a.example.com/x")).toBe(false);

		// Regular-expression characters in a wildcard are literal.
		expect(matchesTriggerUrl(only({ kind: "wildcard", value: "example.com/a+b*" }), "https://example.com/a+b/c")).toBe(true);
		expect(matchesTriggerUrl(only({ kind: "wildcard", value: "example.com/a+b*" }), "https://example.com/aab/c")).toBe(false);
	});

	it("runs regular expressions ignoring case", () => {
		const twitter = only({ kind: "regex", value: "^https://(www\\.)?(twitter|x)\\.com/" });
		expect(matchesTriggerUrl(twitter, "https://X.com/home")).toBe(true);
		expect(matchesTriggerUrl(twitter, "https://example.com/x.com/")).toBe(false);
		// A broken pattern never matches rather than throwing mid-navigation.
		expect(matchesTriggerUrl(only({ kind: "regex", value: "(" }), "https://example.com")).toBe(false);
	});

	it("lets an exclude pattern veto an include", () => {
		const reddit = only({ kind: "domain", value: "reddit.com" }, [{ kind: "domain", value: "old.reddit.com" }]);
		expect(matchesTriggerUrl(reddit, "https://www.reddit.com/")).toBe(true);
		expect(matchesTriggerUrl(reddit, "https://old.reddit.com/")).toBe(false);
	});

	it.each([
		"chrome://settings",
		"about:blank",
		"moz-extension://abc/popup.html",
		"file:///Users/me/youtube.com.html",
		"data:text/html,youtube.com",
		"not a url",
		null,
	])("never matches %s", (address) => {
		expect(matchesTriggerUrl(only({ kind: "contains", value: "" + "youtube" }), address)).toBe(false);
	});
});

describe("parseWebUrl", () => {
	it("returns only http and https addresses", () => {
		expect(parseWebUrl("https://example.com/a")?.hostname).toBe("example.com");
		expect(parseWebUrl("chrome://newtab")).toBeNull();
		expect(parseWebUrl(undefined)).toBeNull();
	});
});
