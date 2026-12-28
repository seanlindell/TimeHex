import { describe, expect, it } from "vitest";
import {
	browserNameFrom,
	connectUrl,
	createConnectRequest,
	describeThisBrowser,
	isConnectRequestLive,
	parsePastedCode,
	readConnectResult,
	s256Challenge,
	CONNECT_REQUEST_LIFETIME_MS,
} from "../lib/pkce";

const CODE = "Sp1lRWz4qY3o6E1cJb9mZ3g7Wn0v2xK5tL8aQ4uH6dF";

describe("s256Challenge", () => {
	it("matches the RFC 7636 example", async () => {
		expect(await s256Challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
	});
});

describe("a connect request", () => {
	it("carries a verifier and state the server accepts, and only the challenge leaves the browser", async () => {
		const request = createConnectRequest("https://timehex.example.com/app", "Firefox on macOS");
		expect(request.verifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
		expect(request.state).toMatch(/^[A-Za-z0-9_-]{16,128}$/);

		const url = new URL(await connectUrl(request));
		expect(url.origin + url.pathname).toBe("https://timehex.example.com/app/connect");
		expect(url.searchParams.get("challenge")).toBe(await s256Challenge(request.verifier));
		expect(url.searchParams.get("state")).toBe(request.state);
		expect(url.searchParams.get("client")).toBe("Firefox on macOS");
		expect(url.toString()).not.toContain(request.verifier);
	});

	it("reads the code only from its own done page with its own state", () => {
		const request = createConnectRequest("https://timehex.example.com/app", "Chrome");
		const done = `https://timehex.example.com/app/connect/done#code=${CODE}&state=${request.state}`;

		expect(readConnectResult(request, done)).toBe(CODE);
		expect(readConnectResult(request, done.replace(request.state, "x".repeat(32)))).toBeNull();
		expect(readConnectResult(request, done.replace("timehex.example.com", "evil.example"))).toBeNull();
		expect(readConnectResult(request, done.replace("https://", "http://"))).toBeNull();
		expect(readConnectResult(request, done.replace("/app/connect/done", "/connect/done"))).toBeNull();
		expect(readConnectResult(request, done.replace(CODE, "short"))).toBeNull();
		expect(readConnectResult(request, `https://timehex.example.com/app/connect/done?code=${CODE}&state=${request.state}`)).toBeNull();
		expect(readConnectResult(request, undefined)).toBeNull();
		expect(readConnectResult(request, "not a url")).toBeNull();
	});

	it("expires", () => {
		const request = createConnectRequest("https://timehex.net", "Chrome", 1_000);
		expect(isConnectRequestLive(request, 1_000 + CONNECT_REQUEST_LIFETIME_MS - 1)).toBe(true);
		expect(isConnectRequestLive(request, 1_000 + CONNECT_REQUEST_LIFETIME_MS)).toBe(false);
		expect(isConnectRequestLive(null)).toBe(false);
	});
});

describe("parsePastedCode", () => {
	it("accepts the code with stray whitespace and nothing else", () => {
		expect(parsePastedCode(`  ${CODE}\n`)).toBe(CODE);
		expect(parsePastedCode(`${CODE}x`)).toBeNull();
		expect(parsePastedCode("")).toBeNull();
	});
});

describe("naming the browser", () => {
	it.each([
		["Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2) Gecko/20100101 Firefox/140.0", "TimeHex extension (Firefox on macOS)"],
		["Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0", "TimeHex extension (Edge on Windows)"],
		["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1", "TimeHex extension (Safari on iPhone)"],
		["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36", "TimeHex extension (Chrome on Linux)"],
	])("names %s", (userAgent, expected) => {
		expect(describeThisBrowser(userAgent, browserNameFrom(userAgent))).toBe(expected);
	});
});
