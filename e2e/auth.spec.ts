import { expect, test } from "./support/fixtures";
import { uniqueSuffix } from "./support/data";

// These tests are about getting a session, so they start without one.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe("email signup, login and logout", () => {
	test("a new user signs up, logs out, and logs back in @mobile", async ({ page, nav }) => {
		const suffix = uniqueSuffix();
		const email = `signup-${suffix}@e2e.test`;
		const password = `signup-password-${suffix}`;

		await nav.open("/signup");
		await expect(page.getByText("Sign Up", { exact: true }).first()).toBeVisible();

		await page.getByLabel("Name").fill(`Signup ${suffix}`);
		await page.getByLabel("Email").fill(email);
		await page.getByLabel("Password", { exact: true }).fill(password);
		await page.getByLabel("Retype Password").fill(password);
		await page.getByRole("button", { name: "Sign Up" }).click();

		// Signup refreshes the session and routes to the dashboard client-side.
		await page.waitForURL("**/dashboard");
		await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

		// Nothing can be tracked without a bucket, so that is the first thing offered, on the page and behind Start.
		await expect(page.getByRole("main").getByRole("link", { name: "Create bucket" })).toBeVisible();
		await page.getByRole("button", { name: "Start", exact: true }).click();
		await page.getByRole("dialog").getByRole("link", { name: "Create bucket" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Bucket" })).toBeVisible();
		await expect(page.getByRole("dialog")).toHaveCount(0);
		// The forms that need one say so too.
		for (const form of ["/entry", "/goal"]) {
			await nav.open(form);
			await expect(page.getByRole("link", { name: "Create a bucket first" })).toHaveAttribute("href", "/bucket");
		}

		await nav.logout();
		await expect(page.getByRole("button", { name: "Login" })).toBeVisible();

		// A protected page without a session bounces back to the login form.
		await page.goto("/buckets");
		await page.waitForURL("**/login");

		await page.getByLabel("Email").fill(email);
		await page.getByLabel("Password", { exact: true }).fill(password);
		await page.getByRole("button", { name: "Login" }).click();

		await page.waitForURL("**/dashboard");
		await nav.openAccountMenu();
		await expect(page.getByText(`Signup ${suffix}`)).toBeVisible();
	});

	test("a wrong password is reported on the form", async ({ page, nav, account }) => {
		await nav.open("/login");

		await page.getByLabel("Email").fill(account.email);
		await page.getByLabel("Password", { exact: true }).fill("not the password");
		await page.getByRole("button", { name: "Login" }).click();

		// The inline alert carries the server's own message, not a generic one.
		await expect(page.getByText("Login Error")).toBeVisible();
		await expect(page.getByText("Invalid credentials")).toBeVisible();
		await expect(page).toHaveURL(/\/login$/);
	});

	test("signing in reaches the dashboard when the session can't be read back", async ({ page, nav, account }) => {
		// The sign-in worked and set the cookie; only the page's own look at the
		// session fails. It used to stay on the form without a word until a refresh.
		await nav.open("/login");
		await page.route("**/api/_auth/session", (route) => route.fulfill({ status: 502, body: "Bad Gateway" }));
		await page.getByLabel("Email").fill(account.email);
		await page.getByLabel("Password", { exact: true }).fill(account.password);
		await page.getByRole("button", { name: "Login" }).click();

		await page.waitForURL("**/dashboard");
		await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
	});

	test("what was typed before the page was ready is kept and signs in", async ({ page, account }) => {
		// A quick typist or a password manager on a slow connection.
		let release!: () => void;
		const scripts = new Promise<void>((resolve) => { release = resolve; });
		await page.route(/\/_nuxt\/.*\.js/, async (route) => { await scripts; await route.continue(); });
		await page.goto("/login", { waitUntil: "commit" });
		await page.getByLabel("Email").fill(account.email);
		await page.getByLabel("Password", { exact: true }).fill(account.password);
		release();

		await page.getByRole("button", { name: "Login" }).click();
		await page.waitForURL("**/dashboard");
		await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
	});

	test("the sign-in forms wait until the page can handle them", async ({ page }) => {
		// Without its scripts the browser would send the form itself: the page
		// reloads with empty fields and nobody is signed in.
		await page.route(/\/_nuxt\/.*\.js/, (route) => route.abort());
		for (const [path, button] of [["/login", "Login"], ["/signup", "Sign Up"]] as const) {
			await page.goto(path);
			await expect(page.getByRole("button", { name: button, exact: true })).toBeDisabled();
		}
	});

	test("emails are normalized across signup and login, malformed addresses are refused, and concurrent duplicate signups refuse cleanly", async ({
		page,
		nav,
		playwright,
		baseURL,
		extraHTTPHeaders,
	}, testInfo) => {
		const suffix = uniqueSuffix();
		const canonical = `norm-${suffix}@e2e.test`;
		const mixed = `  Norm-${suffix}@E2E.Test  `;
		const password = `norm-password-${suffix}`;

		// Isolate this test's signup attempts from the worker's shared IP budget
		// (5/hour per IP), so single-worker runs do not starve later specs.
		const browserIp = `198.51.100.${20 + (testInfo.retry * 2)}`;
		const apiIp = `198.51.100.${21 + (testInfo.retry * 2)}`;
		await page.setExtraHTTPHeaders({ ...extraHTTPHeaders, "x-forwarded-for": browserIp });

		// Malformed email is rejected on the signup form.
		await nav.open("/signup");
		await page.getByLabel("Name").fill(`Norm ${suffix}`);
		await page.getByLabel("Email").fill("not-an-email");
		await page.getByLabel("Password", { exact: true }).fill(password);
		await page.getByLabel("Retype Password").fill(password);
		await page.getByRole("button", { name: "Sign Up" }).click();
		await expect(page.getByText("Enter a valid email address")).toBeVisible();

		// Valid mixed-case/padded signup succeeds and stores the canonical address.
		await page.getByLabel("Email").fill(mixed);
		await page.getByRole("button", { name: "Sign Up" }).click();
		await page.waitForURL("**/dashboard");

		await nav.logout();
		await expect(page.getByRole("button", { name: "Login" })).toBeVisible();

		// Auto-capitalized / uppercase login succeeds against the same account.
		await page.getByLabel("Email").fill(`  ${canonical.toUpperCase()} `);
		await page.getByLabel("Password", { exact: true }).fill(password);
		await page.getByRole("button", { name: "Login" }).click();
		await page.waitForURL("**/dashboard");

		// Duplicate signup in another case and concurrent duplicate signups return controlled refusals, never 500.
		const ctx = await playwright.request.newContext({
			baseURL,
			extraHTTPHeaders: { ...extraHTTPHeaders, "x-forwarded-for": apiIp },
		});
		try {
			const dup = await ctx.post("/api/auth/signup", {
				data: {
					username: "Dup",
					email: canonical.toUpperCase(),
					password,
					retypePassword: password,
				},
			});
			expect(dup.status()).toBe(200);
			expect(await dup.json()).toMatchObject({ Success: false, Message: "Email already in use" });

			const raceEmail = `race-${suffix}@e2e.test`;
			const [first, second] = await Promise.all([
				ctx.post("/api/auth/signup", {
					data: { username: "Race1", email: raceEmail.toUpperCase(), password, retypePassword: password },
				}),
				ctx.post("/api/auth/signup", {
					data: { username: "Race2", email: ` ${raceEmail} `, password, retypePassword: password },
				}),
			]);
			expect(first.status()).toBe(200);
			expect(second.status()).toBe(200);
			const bodies = await Promise.all([first.json(), second.json()]);
			expect(bodies.filter((b) => b.Success)).toHaveLength(1);
			expect(bodies.filter((b) => !b.Success)).toEqual([
				expect.objectContaining({ Success: false, Message: "Email already in use" }),
			]);
		} finally {
			await ctx.dispose();
		}
	});

	// #287: the password rule on the signup form, and an in-app password
	// change that ends every other session but keeps this one. A fresh
	// account, because the change ends sessions the worker's shared account
	// relies on.
	test("a short password is refused at signup, and changing the password signs out other browsers", async ({
		page,
		nav,
		browser,
		baseURL,
		extraHTTPHeaders,
	}, testInfo) => {
		const suffix = uniqueSuffix();
		const email = `change-${suffix}@e2e.test`;
		const password = `change-password-${suffix}`;
		const newPassword = `changed-password-${suffix}`;
		const headers = { ...extraHTTPHeaders, "x-forwarded-for": `198.51.100.${40 + (testInfo.retry * 2)}` };
		await page.setExtraHTTPHeaders(headers);

		await nav.open("/signup");
		await page.getByLabel("Name").fill(`Change ${suffix}`);
		await page.getByLabel("Email").fill(email);
		await page.getByLabel("Password", { exact: true }).fill("1234567");
		await page.getByLabel("Retype Password").fill("1234567");
		await page.getByRole("button", { name: "Sign Up" }).click();
		await expect(page.getByText("Password must be at least 8 characters")).toBeVisible();

		await page.getByLabel("Password", { exact: true }).fill(password);
		await page.getByLabel("Retype Password").fill(password);
		await page.getByRole("button", { name: "Sign Up" }).click();
		await page.waitForURL("**/dashboard");

		// A second browser signed in to the same account.
		const other = await browser.newContext({ baseURL, extraHTTPHeaders: headers, storageState: { cookies: [], origins: [] } });
		try {
			const login = await other.request.post("/api/auth/login", { data: { email, password } });
			expect((await login.json()).Success).toBe(true);
			expect((await other.request.get("/api/user/settings")).status()).toBe(200);

			await nav.open("/settings");
			const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "Change Password" }) });
			await form.getByLabel("Current Password").fill(password);
			await form.getByLabel("New Password", { exact: true }).fill(newPassword);
			await form.getByLabel("Retype New Password").fill(newPassword);
			await form.getByRole("button", { name: "Change Password" }).click();
			await expect(page.getByText("Password changed. Every other browser has been signed out.")).toBeVisible();

			// The other browser's session has ended; this one carries on.
			expect((await other.request.get("/api/user/settings")).status()).toBe(401);
			expect((await page.request.get("/api/user/settings")).status()).toBe(200);
		} finally {
			await other.close();
		}

		await nav.logout();
		await page.getByLabel("Email").fill(email);
		await page.getByLabel("Password", { exact: true }).fill(newPassword);
		await page.getByRole("button", { name: "Login" }).click();
		await page.waitForURL("**/dashboard");
	});

	// PLAT-8 / ACC-11: when signups are closed, login hides the Sign Up link
	// and direct visits to /signup explain that signups are closed without
	// showing a submittable form.
	test("hides the signup link on login and shows a closed notice on /signup when signups are disabled", async ({ page, nav }) => {
		// Answered in the browser, so start on a signed-out page that does not
		// call `useSignupsOpen()` on SSR and navigate client-side.
		await page.route("**/api/auth/signup", (route) =>
			route.request().method() === "GET" ? route.fulfill({ json: { Enabled: false } }) : route.continue(),
		);

		await nav.open("/confirmemailchange");
		await page.evaluate(() => (window as unknown as { useNuxtApp: () => { $router: { push: (path: string) => Promise<void> } } }).useNuxtApp().$router.push("/login"));
		await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();
		await expect(page.getByRole("link", { name: "Don't have an account? Sign Up" })).toBeHidden();

		await page.evaluate(() => (window as unknown as { useNuxtApp: () => { $router: { push: (path: string) => Promise<void> } } }).useNuxtApp().$router.push("/signup"));
		await expect(page.getByText(/not accepting signups/i)).toBeVisible();
		await expect(page.getByRole("button", { name: "Sign Up" })).toBeHidden();
		await expect(page.getByRole("link", { name: "Already have an account? Sign In" })).toBeVisible();
	});

	test("ACC-12: password reset confirms success with no Unauthorized toasts, and signed-out client navigation to protected pages redirects cleanly", async ({ page, nav }) => {
		await page.route("**/api/email/completeResetPassword", (route) =>
			route.fulfill({ json: { Success: true, Message: "Password reset successfully", ResponseObject: null } }),
		);

		await nav.open("/resetpassword?token=00000000-0000-4000-8000-000000000000");
		await page.getByLabel("New Password").fill("a-new-password-1");
		await page.getByLabel("Retype Password").fill("a-new-password-1");
		await page.getByRole("button", { name: "Reset Password" }).click();

		await page.waitForURL("**/login?notice=password_reset");
		await expect(page.getByText(/Your password has been reset/)).toBeVisible();
		await expect(page.getByText("Unauthorized")).toHaveCount(0);

		// A signed-out client-side navigation to a protected page must bounce
		// in route middleware before mounting the dashboard or header fetches.
		const apiCalls: string[] = [];
		page.on("request", (req) => {
			if (new URL(req.url()).pathname.startsWith("/api/dashboard") || new URL(req.url()).pathname.startsWith("/api/flow")) {
				apiCalls.push(req.url());
			}
		});
		await page.evaluate(() => {
			const root = document.getElementById("__nuxt") as (HTMLElement & { __vue_app__?: { config: { globalProperties: { $router?: { push: (to: string) => Promise<void> } } } } }) | null;
			return root?.__vue_app__?.config.globalProperties.$router?.push("/dashboard");
		});
		await page.waitForURL("**/login");
		await expect(page.getByText("Unauthorized")).toHaveCount(0);
		expect(apiCalls).toEqual([]);
	});

	test("ACC-10: verifyemail shows already-verified cleanly without claiming a bad link", async ({ page }) => {
		await page.route("**/api/email/completeVerification*", (route) =>
			route.fulfill({ json: { Success: true, Message: "This email is already verified", ResponseObject: null } }),
		);

		await page.goto("/verifyemail?token=00000000-0000-4000-8000-000000000000");
		await expect(page.getByRole("status").filter({ hasText: "Email verified" })).toContainText("This email is already verified.");
		await expect(page.getByRole("link", { name: "Go to sign in" })).toHaveAttribute("href", "/login");
		await expect(page.getByText("Couldn't verify email")).toHaveCount(0);
	});
});

test.describe("password reset without an email provider", () => {
	test("the bare reset page explains itself, while an issued link still shows the form", async ({ page, nav }) => {
		await nav.open("/resetpassword");
		await expect(page.getByText("Password reset unavailable")).toBeVisible();
		await expect(page.getByLabel("New Password")).toHaveCount(0);

		await nav.open("/resetpassword?token=issued-earlier");
		await expect(page.getByLabel("New Password")).toBeVisible();
		await expect(page.getByText("Password reset unavailable")).toHaveCount(0);
	});
});
