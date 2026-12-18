import { expect, test } from "./support/fixtures";

test.describe("security headers and login CSRF (SEC-5, SEC-10)", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	const STANDARD_PAGES = ["/login", "/settings", "/apidocumentation", "/no-such-page-sec5"];

	for (const path of STANDARD_PAGES) {
		test(`${path} sends framing, nosniff, and referrer headers`, async ({ request }) => {
			const response = await request.get(path, { maxRedirects: 0 });
			const headers = response.headers();

			expect(headers["x-frame-options"]?.toLowerCase()).toBe("deny");
			expect(headers["content-security-policy"] ?? "").toMatch(/frame-ancestors\s+'none'/);
			expect(headers["x-content-type-options"]).toBe("nosniff");
			expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
		});
	}

	for (const path of [
		"/resetpassword?token=example",
		"/verifyemail?token=example",
		"/confirmemailchange?token=example",
		"/cancelemailchange?token=example",
	]) {
		test(`${path} sets Referrer-Policy: no-referrer and Cache-Control: no-store`, async ({ request }) => {
			const response = await request.get(path, { maxRedirects: 0 });
			const headers = response.headers();

			expect(headers["x-frame-options"]?.toLowerCase()).toBe("deny");
			expect(headers["content-security-policy"] ?? "").toMatch(/frame-ancestors\s+'none'/);
			expect(headers["x-content-type-options"]).toBe("nosniff");
			expect(headers["referrer-policy"]).toBe("no-referrer");
			expect(headers["cache-control"]).toBe("no-store");
		});
	}

	test("refuses cross-site form posts to login without setting a session cookie", async ({ request, account }) => {
		const crossSite = await request.post("/api/auth/login", {
			form: { email: account.email, password: account.password },
			headers: {
				"Origin": "https://attacker.example",
				"Sec-Fetch-Site": "cross-site",
				"Sec-Fetch-Mode": "navigate",
			},
			maxRedirects: 0,
		});
		expect(crossSite.status()).toBe(403);
		expect(crossSite.headers()["set-cookie"] ?? "").not.toContain("nuxt-session");

		// Even without Origin / Sec-Fetch-Site, form-encoded login posts are rejected.
		const headerlessForm = await request.post("/api/auth/login", {
			form: { email: account.email, password: account.password },
			maxRedirects: 0,
		});
		expect(headerlessForm.status()).toBe(415);
		expect(headerlessForm.headers()["set-cookie"] ?? "").not.toContain("nuxt-session");
	});

	test("keeps Apple web cross-site form_post callback exempt from CSRF rejection", async ({ request }) => {
		const response = await request.post("/api/auth/appleweb", {
			form: { state: "unknown-state", code: "example" },
			headers: {
				"Origin": "https://appleid.apple.com",
				"Sec-Fetch-Site": "cross-site",
				"Sec-Fetch-Mode": "navigate",
			},
			maxRedirects: 0,
		});

		// Reaches the Apple OAuth handler (302 redirect on missing flow cookie),
		// rather than being blocked by the CSRF middleware with 403/415.
		expect(response.status()).toBe(302);
		expect(response.headers()["location"]).toBe("/login?error=apple_oauth_failed");
	});

	test("keeps API-key JSON and empty-body POSTs working without Origin headers", async ({ request, account }) => {
		const response = await request.post("/api/flow/clear-tags", {
			headers: { Authorization: account.apiKey },
			maxRedirects: 0,
		});
		expect(response.status()).toBe(200);
	});

	test("keeps /openapi.json and /.well-known/apple-app-site-association cacheable", async ({ request }) => {
		const aasa = await request.get("/.well-known/apple-app-site-association");
		expect(aasa.status()).toBe(200);
		expect(aasa.headers()["cache-control"]).toBe("public, max-age=3600");

		const openapi = await request.get("/openapi.json");
		expect(openapi.status()).toBe(200);
		expect((openapi.headers()["cache-control"] ?? "").toLowerCase()).not.toContain("no-store");
	});
});

test.describe("signed-in response caching (SEC2-6)", () => {
	for (const path of ["/api/user/settings", "/api/user/apikeys", "/api/_auth/session", "/api/entry/today"]) {
		test(`GET ${path} sends Cache-Control: no-store`, async ({ page }) => {
			const response = await page.request.get(path);
			expect(response.status()).toBe(200);
			expect(response.headers()["cache-control"]).toBe("no-store");
		});
	}

	for (const path of ["/settings", "/dashboard", "/apidocumentation"]) {
		test(`authenticated SSR page ${path} sends Cache-Control: no-store`, async ({ page }) => {
			const response = await page.request.get(path, {
				headers: { accept: "text/html" },
			});
			expect(response.status()).toBe(200);
			expect(response.headers()["cache-control"]).toBe("no-store");
		});
	}
});

test.describe("query error mapping and verifyemail encoding (SEC2-11)", () => {
	test.describe("login page (signed out)", () => {
		test.use({ storageState: { cookies: [], origins: [] } });

		test("ignores arbitrary ?error= text and maps known codes", async ({ page, nav }) => {
			await nav.open("/login?error=Spoofed+phishing+alert+text");
			await expect(page.getByText("Spoofed phishing alert text")).toHaveCount(0);
			await expect(page.getByRole("alert")).toHaveCount(0);

			await nav.open("/login?error=apple_oauth_failed");
			await expect(page.getByRole("alert")).toContainText("Sign in with Apple failed. Please try again.");
		});

		test("encodes the verification token in the request query", async ({ page }) => {
			let capturedUrl = "";
			await page.route("**/api/email/completeVerification*", async (route) => {
				capturedUrl = route.request().url();
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify({ Success: false, Message: "Invalid token", ResponseObject: null }),
				});
			});

			await page.goto("/verifyemail?token=abc%26injected%3D1");
			await expect(page.getByText("There was an error verifying your email: Invalid token")).toBeVisible();
			const parsed = new URL(capturedUrl);
			expect(parsed.searchParams.get("token")).toBe("abc&injected=1");
			expect(parsed.searchParams.has("injected")).toBe(false);
		});
	});

	test("settings page ignores arbitrary ?autherror= text and maps known codes", async ({ page, nav }) => {
		await nav.open("/settings?autherror=Spoofed+settings+alert+text");
		await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
		await expect(page.getByText("Spoofed settings alert text")).toHaveCount(0);

		await nav.open("/settings?autherror=link_conflict");
		await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
		await expect(page.getByRole("alert")).toContainText("This sign-in method cannot be linked.");
	});
});

test.describe("custom error page (SEC2-12, MOB-12)", () => {
	test("renders a clean TimeHex 404 page without framework branding or path reflection", async ({ page }) => {
		const secretPath = "/no-such-page-probe-xyz";
		const response = await page.goto(secretPath);
		expect(response?.status()).toBe(404);

		await expect(page.locator("main")).toBeVisible();
		await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
		const title = await page.title();
		expect(title).toBe("Page not found · TimeHex");
		expect(title).not.toContain("Nuxt");
		expect(title).not.toContain(secretPath);

		await page.getByRole("link", { name: "Back to dashboard" }).click();
		await page.waitForURL("**/dashboard");
	});
});
