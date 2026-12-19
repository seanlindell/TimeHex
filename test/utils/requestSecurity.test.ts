import { describe, expect, it } from "vitest";
import {
	checkCsrfRequest,
	isTokenPagePath,
	normalizeRequestPath,
	resolveCacheDirective,
} from "~~/server/utils/requestSecurity";

describe("normalizeRequestPath", () => {
	it("strips query strings, trailing slashes, and percent-encoding", () => {
		expect(normalizeRequestPath("/resetpassword?token=abc")).toBe("/resetpassword");
		expect(normalizeRequestPath("/resetpassword/?token=abc")).toBe("/resetpassword");
		expect(normalizeRequestPath("/%61pi/auth/login")).toBe("/api/auth/login");
		expect(normalizeRequestPath("/api/auth/apple%77eb/")).toBe("/api/auth/appleweb");
		expect(normalizeRequestPath("/")).toBe("/");
	});

	it("strips a configured baseURL prefix", () => {
		expect(normalizeRequestPath("/timehex/api/auth/login", "/timehex/")).toBe("/api/auth/login");
		expect(normalizeRequestPath("/timehex", "/timehex/")).toBe("/");
		expect(normalizeRequestPath("/timehex-other/login", "/timehex/")).toBe("/timehex-other/login");
	});

	it("handles malformed percent-encoding without throwing", () => {
		expect(normalizeRequestPath("/%E0%A4%A")).toBe("/%E0%A4%A");
	});
});

describe("isTokenPagePath", () => {
	it("matches resetpassword and verifyemail case-insensitively", () => {
		expect(isTokenPagePath("/resetpassword")).toBe(true);
		expect(isTokenPagePath("/VerifyEmail")).toBe(true);
		expect(isTokenPagePath("/login")).toBe(false);
	});
});

describe("resolveCacheDirective (SEC2-6)", () => {
	it("disables caching for all /api routes, token pages, and authenticated requests", () => {
		expect(resolveCacheDirective("/api/user/settings", false)).toBe("no-store");
		expect(resolveCacheDirective("/api/_auth/session", false)).toBe("no-store");
		expect(resolveCacheDirective("/resetpassword", false)).toBe("no-store");
		expect(resolveCacheDirective("/verifyemail", false)).toBe("no-store");
		expect(resolveCacheDirective("/settings", false)).toBe("no-store");
		expect(resolveCacheDirective("/dashboard", true)).toBe("no-store");
		// Signed-in visits to public pages still carry session data in __NUXT_DATA__.
		expect(resolveCacheDirective("/terms", true)).toBe("no-store");
		expect(resolveCacheDirective("/apidocumentation", true)).toBe("no-store");
		expect(resolveCacheDirective("/", true)).toBe("no-store");
	});

	it("varies anonymous public pages by Cookie and keeps static/public docs cacheable", () => {
		expect(resolveCacheDirective("/", false)).toBe("vary-cookie");
		expect(resolveCacheDirective("/pricing", false)).toBe("vary-cookie");
		expect(resolveCacheDirective("/terms", false)).toBe("vary-cookie");
		expect(resolveCacheDirective("/apidocumentation", false)).toBe("vary-cookie");
		expect(resolveCacheDirective("/openapi.json", false)).toBe("none");
		expect(resolveCacheDirective("/.well-known/apple-app-site-association", false)).toBe("none");
		expect(resolveCacheDirective("/_nuxt/app.js", true)).toBe("none");
	});
});

describe("checkCsrfRequest (SEC-10)", () => {
	it("allows safe methods regardless of origin or fetch metadata", () => {
		expect(
			checkCsrfRequest({
				method: "GET",
				normalizedPath: "/api/auth/google",
				secFetchSite: "cross-site",
				origin: "https://accounts.google.com",
				host: "timehex.net",
			}),
		).toEqual({ ok: true });
	});

	it("refuses cross-site and same-site Sec-Fetch-Site headers on mutating requests", () => {
		for (const secFetchSite of ["cross-site", "same-site", "", "unknown"]) {
			const res = checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/login",
				secFetchSite,
				origin: "https://timehex.net",
				host: "timehex.net",
				contentType: "application/json",
			});
			expect(res).toMatchObject({ ok: false, statusCode: 403, code: "csrf_rejected" });
		}
	});

	it("refuses foreign, null, malformed, or downgraded Origin headers", () => {
		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/login",
				origin: "https://attacker.example",
				host: "timehex.net",
				contentType: "application/json",
			}),
		).toMatchObject({ ok: false, statusCode: 403, code: "csrf_rejected" });

		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/login",
				origin: "null",
				host: "timehex.net",
				contentType: "application/json",
			}),
		).toMatchObject({ ok: false, statusCode: 403, code: "csrf_rejected" });

		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/login",
				origin: "http://timehex.net",
				host: "timehex.net",
				forwardedProto: "https",
				contentType: "application/json",
			}),
		).toMatchObject({ ok: false, statusCode: 403, code: "csrf_rejected" });

		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/login",
				origin: "https://evil.timehex.net",
				host: "timehex.net",
				contentType: "application/json",
			}),
		).toMatchObject({ ok: false, statusCode: 403, code: "csrf_rejected" });
	});

	it("refuses form-encoded, multipart, and text/plain posts to /api/* even without Origin", () => {
		for (const contentType of [
			"application/x-www-form-urlencoded",
			"application/x-www-form-urlencoded; charset=utf-8",
			"multipart/form-data; boundary=---abc",
			"text/plain",
		]) {
			const res = checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/login",
				host: "timehex.net",
				contentType,
			});
			expect(res).toMatchObject({ ok: false, statusCode: 415, code: "unsupported_media_type" });
		}
	});

	it("allows same-origin browser JSON and empty-body mutations", () => {
		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/login",
				secFetchSite: "same-origin",
				origin: "https://timehex.net",
				host: "timehex.net:443",
				forwardedProto: "https",
				contentType: "application/json",
			}),
		).toEqual({ ok: true });

		expect(
			checkCsrfRequest({
				method: "DELETE",
				normalizedPath: "/api/_auth/session",
				secFetchSite: "same-origin",
				origin: "http://127.0.0.1:3100",
				host: "127.0.0.1:3100",
			}),
		).toEqual({ ok: true });

		// Reverse proxy rewriting Host while setting X-Forwarded-Host.
		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/entry/create",
				secFetchSite: "same-origin",
				origin: "https://timehex.net",
				host: "app:3000",
				forwardedHost: "timehex.net",
				contentType: "application/json",
			}),
		).toEqual({ ok: true });
	});

	it("allows native iOS and API-key clients that omit Origin and Sec-Fetch-Site", () => {
		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/token",
				host: "timehex.net",
				contentType: "application/json",
			}),
		).toEqual({ ok: true });

		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/flow/stop",
				host: "timehex.net",
			}),
		).toEqual({ ok: true });
	});

	it("exempts Apple web form_post and Paddle billing webhooks, but not subpaths", () => {
		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/appleweb",
				secFetchSite: "cross-site",
				origin: "https://appleid.apple.com",
				host: "timehex.net",
				contentType: "application/x-www-form-urlencoded",
			}),
		).toEqual({ ok: true });

		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/billing/webhook",
				host: "timehex.net",
				contentType: "application/json",
			}),
		).toEqual({ ok: true });

		expect(
			checkCsrfRequest({
				method: "POST",
				normalizedPath: "/api/auth/appleweb/extra",
				secFetchSite: "cross-site",
				origin: "https://attacker.example",
				host: "timehex.net",
				contentType: "application/x-www-form-urlencoded",
			}),
		).toMatchObject({ ok: false, statusCode: 403 });
	});
});
