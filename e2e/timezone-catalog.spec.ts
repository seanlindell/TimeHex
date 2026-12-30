import type { UserTimezoneView } from "../shared/types/view/UserTimezoneView";
import type { Bucket } from "../shared/types/service/Bucket";
import type { IActionResult } from "../shared/types/view/interfaces/IActionResult";
import { accountNow, accountTime, uniqueSuffix } from "./support/data";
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

test.describe("the day's strip", () => {
	// Its own client IP, so these signups cannot spend the worker's signup budget.
	test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.250.7.1" } });

	test("an older day's strip keeps the clock it was tracked by after the account moves", async ({ page, nav }) => {
		const request = page.request;
		async function post(path: string, data: unknown) {
			const result = await (await request.post(path, { data })).json() as IActionResult<unknown>;
			expect(result.Success, result.Message ?? undefined).toBe(true);
		}
		const suffix = uniqueSuffix();
		await post("/api/auth/signup", { ...signupInput(), timezone: "America/New_York" });
		await post("/api/bucket/create", { name: `Moved ${suffix}`, code: "MOVE", color: "#0ea5e9" });
		const buckets = await (await request.get("/api/bucket/all")).json() as Bucket[];
		await post("/api/entry/create", { timeBucketId: buckets.find((bucket) => bucket.Code === "MOVE")!.Id, startTime: accountTime(2, 22, 0), endTime: accountTime(2, 22, 45), description: `Before the move ${suffix}`, newTags: [] });
		await post("/api/user/timezone", { timezoneName: "Europe/London" });

		await page.addInitScript(() => localStorage.setItem("timehex.dismissedTimezone", "Asia/Calcutta"));
		await nav.open(`/day/${accountNow().minus({ days: 2 }).toISODate()}`);

		// The list and the strip name the same time, and the strip puts it late in the evening.
		await expect(page.getByRole("link", { name: new RegExp(`Before the move ${suffix}`) })).toContainText("10:00 PM");
		const block = page.locator("[data-band-entry=MOVE]");
		const left = await block.evaluate((element) => (element as HTMLElement).offsetLeft / element.parentElement!.offsetWidth);
		expect(left).toBeGreaterThan(0.85);
		await block.hover();
		await expect(page.locator("[data-band-tip]")).toContainText("10:00 PM to 10:45 PM");
	});

	test("the strip's hours stay on the clock when it changes by half an hour", async ({ page, nav }) => {
		const signup = await page.request.post("/api/auth/signup", { data: { ...signupInput(), timezone: "Australia/Lord_Howe" } });
		expect(await signup.json()).toMatchObject({ Success: true });
		await page.addInitScript(() => localStorage.setItem("timehex.dismissedTimezone", "Asia/Calcutta"));

		// 2:00 became 2:30, so this day has 23.5 hours and 6 a.m. comes 5.5 hours in.
		await nav.open("/day/2026-10-04");
		const hour = page.getByText("6a", { exact: true });
		await expect(hour).toBeAttached();
		expect(await hour.evaluate((element) => Number.parseFloat((element as HTMLElement).style.left))).toBeCloseTo((5.5 / 23.5) * 100, 1);
	});
});
