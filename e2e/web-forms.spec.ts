import type { Page } from "@playwright/test";
import type { IActionResult } from "../shared/types/view/interfaces/IActionResult";
import { accountNow, accountToday, uniqueCode, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/** The duration box the goal form draws for one day type ("Goal", "Weekday Goal", "Monday", …). */
function rangeBox(page: Page, label: string) {
	return page
		.locator("div.flex.flex-col.gap-2")
		.filter({ has: page.getByText(label, { exact: true }) })
		.last();
}

test.describe("web forms", () => {
	test("FE-1: a bucket form opened directly stays in the app after Save", async ({ page, nav }) => {
		// A bookmark, a new tab or a pasted link: the form is the first page the
		// tab shows inside the app, so `router.back()` has nowhere in the app to go.
		await nav.open("/bucket");
		await page.getByLabel("Name").fill(`Direct ${uniqueSuffix()}`);
		await page.getByLabel("Code").fill(uniqueCode("B"));
		await page.getByRole("button", { name: "Random Color" }).click();
		await page.getByRole("button", { name: "Save" }).click();

		await expect(page).toHaveURL(/\/buckets$/);
	});

	test("FE-1: a tag form opened directly stays in the app after Save", async ({ page, nav }) => {
		await nav.open("/tag");
		await page.getByLabel("Name").fill(`Direct ${uniqueSuffix()}`);
		await page.getByLabel("Code").fill(uniqueCode("T"));
		await page.getByRole("button", { name: "Random Color" }).click();
		await page.getByRole("button", { name: "Save" }).click();

		await expect(page).toHaveURL(/\/tags$/);
	});

	test("FE-1: a goal form opened directly returns to Goals after Save", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600 });

		await nav.open(`/goal/${goal.Id}`);
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page).toHaveURL(/\/goals$/);
	});

	test("FE-1: an override opened directly returns to its day after Save", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600 });
		const date = accountToday();

		await nav.open(`/goaloverride?goalId=${goal.Id}&date=${date}`);
		await page.getByLabel("Reason").fill("Shorter day");
		await page.getByRole("button", { name: "Set a minimum" }).click();
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page).toHaveURL(new RegExp(`/day/${date}$`));
	});

	test("FE-7: an entry that no longer exists does not open as a form dated 1969", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const now = Math.floor(Date.now() / 1000);
		const id = await api.createEntry({ bucketId: bucket.Id, startTime: now - 7200, endTime: now - 3600 });
		// Deleted on another device, or a stale link in the browser history.
		const deleted = await page.request.post("/api/entry/delete", { data: { id } });
		expect(((await deleted.json()) as IActionResult<null>).Success).toBe(true);

		await nav.open(`/entry/${id}`);
		await expect(page.getByRole("heading", { level: 1, name: "Entry not found" })).toBeVisible();
		await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
		await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
	});

	test("FE-9: clearing the day list's minimum duration throws no error", async ({ page, nav, api }) => {
		// The filter shows once the day has something to filter.
		const bucket = await api.createBucket();
		const now = Math.floor(accountNow().toSeconds());
		await api.createEntry({ bucketId: bucket.Id, startTime: now - 60, endTime: now });
		const errors: string[] = [];
		page.on("pageerror", (error) => errors.push(error.message));
		page.on("console", (message) => {
			if (message.type() === "error") errors.push(message.text());
		});

		await nav.open(`/day/${accountToday()}`);
		const minimum = page.getByLabel("Hide entries under");
		await expect(minimum).toBeVisible();
		await minimum.fill("");
		await minimum.blur();
		await expect.poll(() => page.evaluate(() => localStorage.getItem("minimumMiniutes"))).toBe("");

		await page.reload();
		await expect(minimum).toHaveValue("");

		expect(errors).toEqual([]);
	});

	for (const entity of ["Entry", "Bucket", "Tag", "Goal"]) {
		test(`USE-11: a missing ${entity.toLowerCase()} displays a not-found page`, async ({ page, nav }) => {
			await nav.open(`/${entity.toLowerCase()}/999999`);
			await expect(page.getByRole("heading", { level: 1, name: `${entity} not found` })).toBeVisible();
			await expect(page.getByRole("button", { name: /^(Save|Delete)$/ })).toHaveCount(0);
		});
	}

	test("USE-12: Day Summary does not emit width:NaN% when goals exist and 0 time is tracked", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `ZeroDay ${uniqueSuffix()}` });
		await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: `ZeroGoal ${uniqueSuffix()}` });

		const tomorrowIso = accountNow().plus({ days: 1 }).toISODate()!;
		await nav.open(`/day/${tomorrowIso}`);
		await expect(page.getByText("Goal Progress")).toBeVisible();

		const hasNaNStyle = await page.evaluate(() =>
			Array.from(document.querySelectorAll("[style]")).some((el) => (el.getAttribute("style") ?? "").includes("NaN")),
		);
		expect(hasNaNStyle).toBe(false);
	});

	test("GOAL-3: after changing the goal type, every minimum the form shows is the minimum it saves", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const code = uniqueCode("G");

		await nav.open("/dashboard");
		await nav.to("Goals");
		await page.getByRole("link", { name: "Create goal" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Goal" })).toBeVisible();

		await page.getByLabel("Goal Name", { exact: true }).fill(`Goal ${uniqueSuffix()}`);
		await page.getByLabel("Code", { exact: true }).fill(code);
		await page.getByRole("combobox", { name: "Goal Buckets" }).click();
		await page.getByRole("option", { name: bucket.Name }).click();
		await page.keyboard.press("Escape");

		// The form opens on "Goal for all days" with Min 00:00:00. Set it to 1h…
		await rangeBox(page, "Goal").getByRole("spinbutton", { name: "hour", exact: true }).focus();
		await page.keyboard.press("ArrowUp");
		await expect(rangeBox(page, "Goal").getByRole("spinbutton", { name: "hour", exact: true })).toHaveText("01");

		// …then decide weekdays and weekends should be separate.
		await page.getByRole("radio", { name: "Separate weekend/weekday goals" }).check();
		const weekdayHour = rangeBox(page, "Weekday Goal").getByRole("spinbutton", { name: "hour", exact: true });
		const weekendHour = rangeBox(page, "Weekend Goal").getByRole("spinbutton", { name: "hour", exact: true });
		await expect(weekendHour).toBeVisible();
		const shown = {
			weekdays: Number(await weekdayHour.textContent()) * 3600,
			weekends: Number(await weekendHour.textContent()) * 3600,
		};

		const request = page.waitForRequest((r) => r.url().endsWith("/api/goal/create") && r.method() === "POST");
		await page.getByRole("button", { name: "Save" }).click();
		const body = (await request).postDataJSON() as { goalRanges: { TimeType: string; Minimum: number | null }[] };
		const saved = Object.fromEntries(body.goalRanges.map((range) => [range.TimeType, range.Minimum]));

		expect(saved).toEqual(shown);
		await expect(page).toHaveURL(/\/goals$/);
	});

	test("a goal without limits opens as one for all days, and changing its type leaves nothing behind", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: null });
		await nav.open("/goals");
		await page.getByText(goal.Code, { exact: true }).click();

		await expect(page.getByRole("radio", { name: "Goal for all days" })).toBeChecked();
		await page.getByRole("radio", { name: "Separate weekend/weekday goals" }).check();
		await expect(page.getByRole("group", { name: "Weekend Goal", exact: true })).toBeVisible();
		await expect(page.getByRole("group", { name: "Goal", exact: true })).toHaveCount(0);

		const request = page.waitForRequest((r) => r.url().endsWith("/api/goal/edit") && r.method() === "POST");
		await page.getByRole("button", { name: "Save" }).click();
		const body = (await request).postDataJSON() as { goalRanges: { TimeType: string }[] };
		expect(body.goalRanges.map((range) => range.TimeType).sort()).toEqual(["weekdays", "weekends"]);
		await expect(page).toHaveURL(/\/goals$/);
	});

	test("a goal saved for weekdays only shows its weekend without a limit, and gets one when it is set", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 7200, timeType: "weekdays" });
		await nav.open("/goals");
		await page.getByText(goal.Code, { exact: true }).click();

		const weekend = page.getByRole("group", { name: "Weekend Goal", exact: true });
		await weekend.getByRole("button", { name: "Set a minimum for Weekend Goal", exact: true }).click();
		// The button is gone, so the keyboard goes on in the field that replaced it.
		await expect(weekend.getByRole("spinbutton", { name: "hour", exact: true })).toBeFocused();
		await page.keyboard.press("ArrowUp");

		// Two schedules on one form: each one's controls say whose they are, and no two fields share an id.
		await expect(page.getByRole("button", { name: "Remove the minimum for Weekday Goal", exact: true })).toBeVisible();
		await expect(page.getByRole("button", { name: "Remove the minimum for Weekend Goal", exact: true })).toBeVisible();
		const repeated = await page.locator("form [id]").evaluateAll((all) => all.map(({ id }) => id).filter((id, i, ids) => ids.indexOf(id) !== i));
		expect(repeated).toEqual([]);

		const request = page.waitForRequest((r) => r.url().endsWith("/api/goal/edit") && r.method() === "POST");
		await page.getByRole("button", { name: "Save" }).click();
		const body = (await request).postDataJSON() as { goalRanges: { TimeType: string; Minimum: number | null }[] };
		expect(Object.fromEntries(body.goalRanges.map((range) => [range.TimeType, range.Minimum]))).toEqual({ weekdays: 7200, weekends: 3600 });
		await expect(page).toHaveURL(/\/goals$/);
	});

	test("the goal form says how its weight counts under the account's scoring", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600 });
		await nav.open(`/goal/${goal.Id}`);
		await expect(page.getByText(/^Your score uses weight per (goal|minute)\./)).toBeVisible();
	});

	test("a day that gets its first limit keeps its place in the week", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, timeType: "monday" });
		await nav.open("/goals");
		await page.getByText(goal.Code, { exact: true }).click();

		const days = page.getByRole("group", { name: /^\w+day$/ });
		const week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
		const names = () => days.evaluateAll((groups) => groups.map((group) => group.getAttribute("aria-label")));
		await expect(days).toHaveCount(7);
		expect(await names()).toEqual(week);
		await page.getByRole("button", { name: "Set a minimum for Friday" }).click();
		await expect(page.getByRole("group", { name: "Friday minimum" }).getByRole("spinbutton", { name: "hour", exact: true })).toBeFocused();
		expect(await names()).toEqual(week);
	});

	test("USE2-12: restoring one bucket while the list loads keeps Permanent Delete enabled for the other bucket", async ({ page, nav, api }) => {
		const restoredBucket = await api.createBucket();
		const otherBucket = await api.createBucket();
		for (const bucket of [restoredBucket, otherBucket]) {
			const response = await page.request.post("/api/bucket/delete", { data: { id: bucket.Id } });
			expect(((await response.json()) as IActionResult<null>).Success).toBe(true);
		}

		// Restore from another client just before the list requests the impact.
		await page.route(`**/api/bucket/deleteimpact/${restoredBucket.Id}`, async (route) => {
			const response = await page.request.post("/api/bucket/restore", { data: { id: restoredBucket.Id } });
			expect(((await response.json()) as IActionResult<null>).Success).toBe(true);
			await route.continue();
		}, { times: 1 });

		await nav.open("/buckets");
		await page.getByRole("button", { name: "Deleted Buckets" }).click();
		const otherCard = page.getByText(otherBucket.Name, { exact: true }).locator("..");
		await expect(otherCard.getByRole("button", { name: "Permanently delete bucket" })).toBeEnabled();
	});
});
