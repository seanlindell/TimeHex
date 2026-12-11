import { request as playwrightRequest } from "@playwright/test";
import type { IActionResult } from "../shared/types/view/interfaces/IActionResult";
import { expect, test } from "./support/fixtures";
import { ACCOUNT_TIMEZONE, uniqueSuffix } from "./support/data";

// #283 (DAT-13, USE2-5): deleting an account ends its other sessions. A
// session cookie is sealed rather than stored, so the second browser still
// holds a cookie that decrypts; what must stop it is the server noticing the
// account is gone, answering 401 rather than 200 on a read or 500 on a write.
//
// Its own account, since the test deletes it, and its own client IP, so the
// extra signup cannot spend the worker's signup budget.
test.use({
	storageState: { cookies: [], origins: [] },
	extraHTTPHeaders: { "x-forwarded-for": "10.250.0.1" },
});

test("deleting an account signs its other browsers out", async ({ page, context, nav, baseURL }) => {
	const suffix = uniqueSuffix();
	const password = `delete-password-${suffix}`;
	const signup = (await (await page.request.post("/api/auth/signup", {
		data: {
			username: `Delete ${suffix}`,
			email: `delete-${suffix}@e2e.test`,
			password,
			retypePassword: password,
			timezone: ACCOUNT_TIMEZONE,
		},
	})).json()) as IActionResult<null>;
	expect(signup.Success, signup.Message).toBe(true);

	// This browser is signed in and looking at the dashboard.
	await nav.open("/dashboard");
	await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

	// Another browser holding the same sign-in deletes the account.
	const other = await playwrightRequest.newContext({
		baseURL,
		storageState: await context.storageState(),
		extraHTTPHeaders: { "x-forwarded-for": "10.250.0.1" },
	});
	try {
		const deletion = (await (await other.post("/api/user/deleteAccount", { data: { password } })).json()) as IActionResult<null>;
		expect(deletion.Success, deletion.Message).toBe(true);
	} finally {
		await other.dispose();
	}

	// The first browser's reads and writes are both refused as signed out.
	const statuses = await page.evaluate(async () => {
		const read = await fetch("/api/user/settings");
		const write = await fetch("/api/user/settings", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ partial: true, username: "after deletion" }),
		});
		return [read.status, write.status];
	});
	expect(statuses).toEqual([401, 401]);

	// And the refusal cleared its cookie, so the next page is the sign-in form.
	await page.goto("/buckets");
	await page.waitForURL("**/login");
});
