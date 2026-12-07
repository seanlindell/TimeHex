import type { UserTimezoneView } from "../shared/types/view/UserTimezoneView";
import type { IActionResult } from "../shared/types/view/interfaces/IActionResult";
import { uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

test.use({ storageState: { cookies: [], origins: [] }, timezoneId: "Asia/Calcutta" });

function signupInput() {
	const suffix = uniqueSuffix();
	return {
		username: `Timezone ${suffix}`,
		email: `timezone-${suffix}@e2e.test`,
		password: `timezone-password-${suffix}`,
		retypePassword: `timezone-password-${suffix}`,
	};
}

test("USE-3: signup and timezone update accept modern and legacy IANA names", async ({ page, nav }) => {
	// Exercise the legacy spelling even if the installed browser starts
	// reporting the modern spelling for this context in a future version.
	await page.addInitScript(() => {
		const original = Intl.DateTimeFormat.prototype.resolvedOptions;
		Intl.DateTimeFormat.prototype.resolvedOptions = function () {
			const options = original.call(this);
			return options.timeZone === "Asia/Kolkata" ? { ...options, timeZone: "Asia/Calcutta" } : options;
		};
	});
	const request = page.request;

	const registered = await request.post("/api/auth/signup", { data: { ...signupInput(), timezone: "Asia/Calcutta" } });
	expect(await registered.json()).toMatchObject({ Success: true });
	const saved = await request.get("/api/user/timezone");
	expect((await saved.json() as UserTimezoneView).TimezoneName).toBe("Asia/Kolkata");

	await nav.open("/dashboard");
	const prompt = page.getByRole("dialog", { name: "Update your timezone?" });
	await expect(prompt).not.toBeVisible();

	for (const timezoneName of ["Asia/Kolkata", "Europe/Kyiv"]) {
		const response = await request.post("/api/user/timezone", { data: { timezoneName } });
		const result = await response.json() as IActionResult<null>;
		expect(result.Success, result.Message ?? undefined).toBe(true);
	}

	await nav.open("/dashboard");
	await expect(prompt).toBeVisible();
});

test("signup uses the default when the device reports an unknown zone", async ({ request }) => {
	const response = await request.post("/api/auth/signup", { data: { ...signupInput(), timezone: "Mars/Olympus" } });
	expect(await response.json()).toMatchObject({ Success: true });

	const saved = await request.get("/api/user/timezone");
	expect((await saved.json() as UserTimezoneView).TimezoneName).toBe("America/New_York");
});
