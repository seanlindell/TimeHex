import { describe, expect, it } from "vitest";
import { isAllowedRedirectUri, matchesRegisteredRedirect, redirectDestination } from "~~/shared/utils/oauthRedirect";

describe("isAllowedRedirectUri", () => {
	it.each([
		"https://claude.ai/api/mcp/auth_callback",
		"https://chatgpt.com/connector/oauth/abc",
		"http://localhost:3118/callback",
		"http://127.0.0.1/callback",
		"http://[::1]:9000/callback",
		"cursor://anysphere.cursor-mcp/oauth/callback",
	])("accepts %s", (uri) => expect(isAllowedRedirectUri(uri)).toBe(true));

	it.each([
		"http://example.com/callback",
		"http://localhost.example.com/callback",
		"javascript:alert(1)",
		"JavaScript://x/%0aalert(1)",
		"java\nscript:alert(1)",
		" https://example.com",
		"data:text/html,x",
		"https://user:pass@example.com/",
		"https://example.com/#fragment",
		"https://example.com/#",
		"/relative",
		"",
		42,
		null,
	])("refuses %s", (uri) => expect(isAllowedRedirectUri(uri)).toBe(false));
});

describe("matchesRegisteredRedirect", () => {
	it("ignores the port of a loopback address, and nothing else about it", () => {
		const registered = ["http://localhost:3118/callback"];
		expect(matchesRegisteredRedirect("http://localhost:50000/callback", registered)).toBe(true);
		expect(matchesRegisteredRedirect("http://localhost:50000/other", registered)).toBe(false);
		expect(matchesRegisteredRedirect("http://127.0.0.1:3118/callback", registered)).toBe(false);
	});

	it("matches any other address exactly", () => {
		const registered = ["https://claude.ai/callback"];
		expect(matchesRegisteredRedirect("https://claude.ai/callback", registered)).toBe(true);
		expect(matchesRegisteredRedirect("https://claude.ai:8443/callback", registered)).toBe(false);
		expect(matchesRegisteredRedirect("https://claude.ai/callback?next=x", registered)).toBe(false);
		expect(matchesRegisteredRedirect("https://claude.ai.example.com/callback", registered)).toBe(false);
	});
});

it("names where an approval leads", () => {
	expect(redirectDestination("https://chatgpt.com/x")).toEqual({ Kind: "website", Name: "chatgpt.com" });
	expect(redirectDestination("http://127.0.0.1:1/x")).toEqual({ Kind: "computer", Name: "127.0.0.1" });
	expect(redirectDestination("cursor://a/b")).toEqual({ Kind: "app", Name: "cursor:" });
});
