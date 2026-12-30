import type { APIRequestContext } from "@playwright/test";
import type { DateTime } from "luxon";
import type { EntryView } from "../shared/types/view/EntryView";
import { accountNow, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * A past day on the account's clock, fixed once: the page a test opens and the
 * entries it seeds must name the same day even if midnight passes in between.
 */
function pastDay(daysAgo: number): {
	date: string;
	at: (hour: number, minute?: number) => number;
	nextDayAt: (hour: number, minute?: number) => number;
} {
	const day: DateTime = accountNow().minus({ days: daysAgo }).startOf("day");
	return {
		date: day.toISODate()!,
		at: (hour, minute = 0) => Math.floor(day.set({ hour, minute }).toSeconds()),
		nextDayAt: (hour, minute = 0) => Math.floor(day.plus({ days: 1 }).set({ hour, minute }).toSeconds()),
	};
}

test.describe("adding an entry from a day", () => {
	test("opens on that day after its last entry and comes back to the day @mobile", async ({ page, nav, api }) => {
		// Four days back: no other spec writes there, so this day's last entry
		// is the one created here, whatever ran earlier in the worker.
		const { date, at } = pastDay(4);
		const bucket = await api.createBucket();
		const earlier = `Earlier ${uniqueSuffix()}`;
		const added = `Forgotten ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: at(9), endTime: at(10, 30), description: earlier });

		await nav.open(`/day/${date}`);
		await expect(page.getByText(earlier)).toBeVisible();
		await page.getByRole("link", { name: "Add entry" }).click();

		// The form follows the day's last entry for an hour: 10:30 to 11:30.
		await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
		await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();
		await page.getByRole("combobox", { name: "Bucket" }).click();
		await page.getByRole("option", { name: bucket.Name }).click();
		await page.getByLabel("Description").fill(added);
		await page.getByRole("button", { name: "Save" }).click();

		// Back on the same day, which lists the new entry beside the old one.
		await page.waitForURL(`**/day/${date}`);
		const entry = page.getByRole("link").filter({ hasText: added });
		await expect(entry).toBeVisible();
		await expect(entry).toContainText("10:30 AM");
		await expect(entry).toContainText("11:30 AM");
		await expect(page.getByText(earlier)).toBeVisible();
	});

	test("on a phone, the entry count leads down to the entries @mobile", async ({ page, nav, api }, testInfo) => {
		const bucket = await api.createBucket();
		const day = pastDay(9);
		await api.createEntry({ bucketId: bucket.Id, startTime: day.at(9), endTime: day.at(10) });
		await nav.open(`/day/${day.date}`);
		const link = page.getByRole("link", { name: /^\d+ entr(y|ies)$/ });
		if (testInfo.project.name !== "mobile") {
			await expect(link).toBeHidden();
			return;
		}
		const heading = page.getByRole("heading", { name: "Entries" });
		await expect(heading).not.toBeInViewport();
		await link.click();
		await expect(heading).toBeInViewport();
	});

	test("stops where a running timer started", async ({ page, nav, api }) => {
		// Six days back, a day no other spec writes to.
		const { date, at } = pastDay(6);
		const bucket = await api.createBucket();
		const earlier = `Before timer ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: at(9), endTime: at(10, 30), description: earlier });
		await api.startFlow({ bucketId: bucket.Id, startTime: at(11) });
		try {
			await nav.open(`/day/${date}`);
			await expect(page.getByText(earlier)).toBeVisible();
			await page.getByRole("link", { name: "Add entry" }).click();

			// 10:30, where the last entry ended, to 11:00, where the timer took over.
			await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
			await expect(page.getByText("Duration: 30 min", { exact: true })).toBeVisible();
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});

	test("after a switch, offers the free time before the last entry rather than its hour", async ({ page, nav, api }) => {
		const { date, at } = pastDay(10);
		const bucket = await api.createBucket();
		const first = `Morning ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: at(7), endTime: at(8, 30), description: first });
		await api.createEntry({ bucketId: bucket.Id, startTime: at(9), endTime: at(10), description: `Before switch ${uniqueSuffix()}` });
		// The timer starts where the last entry ended, as a switch leaves them.
		await api.startFlow({ bucketId: bucket.Id, startTime: at(10) });
		try {
			await nav.open(`/day/${date}`);
			await expect(page.getByText(first)).toBeVisible();
			await page.getByRole("link", { name: "Add entry" }).click();

			// 8:30 to 9:00, the gap between the entries, not 9:00 to 10:00 again.
			await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
			await expect(page.getByText("Duration: 30 min", { exact: true })).toBeVisible();
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});

	test("counts an entry running past midnight as taken", async ({ page, nav, api }) => {
		// Twelve days back; the overnight entry ends eleven days back, a day no
		// other spec writes to.
		const { date, at, nextDayAt } = pastDay(12);
		const bucket = await api.createBucket();
		const first = `Early evening ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: at(19), endTime: at(20, 20), description: first });
		await api.createEntry({ bucketId: bucket.Id, startTime: at(21), endTime: at(22, 30), description: `Late evening ${uniqueSuffix()}` });
		await api.createEntry({ bucketId: bucket.Id, startTime: at(22, 30), endTime: nextDayAt(0, 45), description: `Overnight ${uniqueSuffix()}` });

		await nav.open(`/day/${date}`);
		await expect(page.getByText(first)).toBeVisible();
		await page.getByRole("link", { name: "Add entry" }).click();

		// 20:20 to 21:00, the free gap: not 22:30 to 23:30, under the overnight entry.
		await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
		await expect(page.getByText("Duration: 40 min", { exact: true })).toBeVisible();
	});

	test("asks for the account's time zone afresh, in case it changed elsewhere", async ({ page, nav }) => {
		const { date } = pastDay(13);
		await nav.open(`/day/${date}`);
		// The page already has the zone from its first load; the form asks again.
		const asked = page.waitForRequest((request) => request.url().includes("/api/user/timezone"), { timeout: 5_000 });
		await page.getByRole("link", { name: "Add entry" }).click();
		await asked;
		await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();
	});

	test("still opens with usable times when the browser doesn't know the account's zone", async ({ page, nav }) => {
		const { date } = pastDay(14);
		await nav.open(`/day/${date}`);
		// As if the account's zone were newer than this browser's time-zone data.
		await page.route("**/api/user/timezone", (route) =>
			route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ TimezoneId: 1, TimezoneName: "Mars/Olympus_Mons" }) }),
		);
		try {
			await page.getByRole("link", { name: "Add entry" }).click();
			await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
			await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();
		} finally {
			await page.unroute("**/api/user/timezone");
		}
	});

	test("Cancel waits while a save is out, which then returns to the day once", async ({ page, nav, api }) => {
		const { date } = pastDay(7);
		const bucket = await api.createBucket();
		const added = `Slow save ${uniqueSuffix()}`;
		let release!: () => void;
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route("**/api/entry/create", async (route) => {
			await held;
			await route.continue();
		});
		try {
			await nav.open(`/day/${date}`);
			await page.getByRole("link", { name: "Add entry" }).click();
			await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
			await page.getByRole("combobox", { name: "Bucket" }).click();
			await page.getByRole("option", { name: bucket.Name }).click();
			await page.getByLabel("Description").fill(added);
			await page.getByRole("button", { name: "Save" }).click();

			await expect(page.getByRole("button", { name: "Cancel" })).toBeDisabled();
			release();
			await page.waitForURL(`**/day/${date}`);
			await expect(page.getByRole("link").filter({ hasText: added })).toBeVisible();
		} finally {
			release();
			await page.unroute("**/api/entry/create");
		}
	});

	test("a day that fails to load offers a retry instead of a form on 1970", async ({ page, nav }) => {
		const { date } = pastDay(8);
		let failing = true;
		await page.route("**/api/entry/summary**", (route) =>
			failing ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue(),
		);
		try {
			await nav.open(`/entry?date=${date}`);
			await expect(page.getByRole("alert").filter({ hasText: "Couldn't work out the day" })).toBeVisible();
			await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);

			failing = false;
			await page.getByRole("button", { name: "Retry" }).click();
			// An empty day, so 9:00 to 10:00.
			await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();
			await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
		} finally {
			await page.unroute("**/api/entry/summary**");
		}
	});

	test("Cancel can't go back twice while the day is loading", async ({ page, nav }) => {
		const { date } = pastDay(9);
		let release!: () => void;
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		await nav.open(`/day/${date}`);
		await page.getByRole("link", { name: "Add entry" }).click();
		await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();
		await page.route("**/api/composite/day**", async (route) => {
			await held;
			await route.continue();
		});
		try {
			const cancel = page.getByRole("button", { name: "Cancel" });
			await cancel.click();
			// The form is still on screen while the day loads, with Cancel spent.
			await expect(cancel).toBeDisabled();
			release();
			await page.waitForURL(`**/day/${date}`);
			await expect(page.getByRole("link", { name: "Add entry" })).toBeVisible();
		} finally {
			release();
			await page.unroute("**/api/composite/day**");
		}
	});

	test("asks the server for the day's bounds, uses them for the form and summary query, and retries if that fails", async ({ page, nav, api }) => {
		const { date, at, nextDayAt } = pastDay(15);
		const bucket = await api.createBucket();
		const added = `Server bounds ${uniqueSuffix()}`;
		let failing = true;
		// Distinctive 11:15 AM morning so the test proves the form uses the
		// server's bounds rather than computing 9:00 AM locally.
		const stubBounds = { DayStart: at(0), NextDayStart: nextDayAt(0), Morning: at(11, 15) };
		await page.route("**/api/user/day-bounds**", (route) =>
			failing
				? route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
				: route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(stubBounds) }),
		);
		try {
			await nav.open(`/entry?date=${date}`);
			await expect(page.getByRole("alert").filter({ hasText: "Couldn't work out the day" })).toBeVisible();
			await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);

			failing = false;
			const boundsRequest = page.waitForRequest(
				(request) => request.url().includes(`/api/user/day-bounds?date=${date}`),
				{ timeout: 5_000 },
			);
			const summaryRequest = page.waitForRequest(
				(request) => request.url().includes(`/api/entry/summary`)
					&& request.url().includes(`startTime=${stubBounds.DayStart}`)
					&& request.url().includes(`endTime=${stubBounds.NextDayStart}`)
					&& request.url().includes("overlapping=true"),
				{ timeout: 5_000 },
			);
			await page.getByRole("button", { name: "Retry" }).click();
			await boundsRequest;
			await summaryRequest;
			await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();

			await page.getByRole("combobox", { name: "Bucket" }).click();
			await page.getByRole("option", { name: bucket.Name }).click();
			await page.getByLabel("Description").fill(added);
			const createRequest = page.waitForRequest((request) => request.url().endsWith("/api/entry/create"));
			await page.getByRole("button", { name: "Save" }).click();
			const payload = (await createRequest).postDataJSON() as { startTime: number; endTime: number };
			expect(payload.startTime).toBe(stubBounds.Morning);
			expect(payload.endTime).toBe(stubBounds.Morning + 3600);
		} finally {
			await page.unroute("**/api/user/day-bounds**");
		}
	});

	test("refuses to open a zero-length form for a skipped date", async ({ page, nav }) => {
		const { date, at } = pastDay(16);
		const instant = at(0);
		await page.route("**/api/user/day-bounds**", (route) =>
			route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({ DayStart: instant, NextDayStart: instant, Morning: instant }),
			}),
		);
		try {
			await nav.open(`/entry?date=${date}`);
			await expect(page.getByRole("alert").filter({ hasText: "That date was skipped" })).toBeVisible();
			await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
		} finally {
			await page.unroute("**/api/user/day-bounds**");
		}
	});

	test("Cancel leaves the form without saving", async ({ page, nav }) => {
		const { date } = pastDay(5);

		await nav.open(`/day/${date}`);
		await page.getByRole("link", { name: "Add entry" }).click();
		await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
		// A day with nothing on it starts at 9:00 for an hour.
		await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();

		await page.getByRole("button", { name: "Cancel" }).click();
		await page.waitForURL(`**/day/${date}`);
		await expect(page.getByRole("link", { name: "Add entry" })).toBeVisible();
	});
});

test.describe("splitting an entry from a day", () => {
	/** The entries of one bucket on a day, as the day's list reads them. */
	async function entriesOf(request: APIRequestContext, date: string, bucketId: number): Promise<EntryView[]> {
		const entries = (await (await request.get(`/api/entry/summary?date=${date}`)).json()) as EntryView[];
		return entries.filter((entry) => entry.TimeBucketId === bucketId).sort((a, b) => a.StartTime - b.StartTime);
	}

	test("Split cuts the entry in two where the user chose, and the list follows @mobile", async ({ page, nav, api, request }) => {
		const { date, at } = pastDay(18);
		const bucket = await api.createBucket();
		const tag = await api.createTag();
		const description = `Two tasks ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: at(9), endTime: at(11), description, tagIds: [tag.Id] });

		await nav.open(`/day/${date}`);
		const rows = page.getByRole("link").filter({ hasText: description });
		await expect(rows).toHaveCount(1);
		await page.getByRole("button", { name: `Split entry ${bucket.Code} ${description}` }).click();

		// It opens on the middle of the entry, 10:00.
		const dialog = page.getByRole("dialog", { name: "Split entry" });
		await expect(dialog.getByText(`Becomes 1 h + 1 h, both in ${bucket.Name}.`)).toBeVisible();

		// 12:00 is past the end; 9:00 is the start itself, which would leave an empty half.
		const splitButton = dialog.getByRole("button", { name: "Split", exact: true });
		const hour = dialog.getByRole("spinbutton", { name: /^hour/ });
		await hour.press("ArrowUp");
		await hour.press("ArrowUp");
		await expect(dialog.getByText("The split point must be inside the entry.")).toBeVisible();
		await expect(splitButton).toBeDisabled();
		for (let presses = 0; presses < 3; presses++) await hour.press("ArrowDown");
		await expect(splitButton).toBeDisabled();

		await dialog.getByRole("spinbutton", { name: /^minute/ }).press("ArrowUp");
		await expect(dialog.getByText("Becomes 1 min + 1 h 59 min")).toBeVisible();
		await hour.press("ArrowUp");
		await expect(dialog.getByText("Becomes 1 h 1 min + 59 min")).toBeVisible();
		await splitButton.click();

		await expect(dialog).toBeHidden();
		await expect(rows).toHaveCount(2);
		await expect(rows.filter({ hasText: "9:00 AM" })).toContainText("10:01 AM");
		await expect(rows.filter({ hasText: "11:00 AM" })).toContainText("10:01 AM");

		const halves = await entriesOf(request, date, bucket.Id);
		expect(halves.map((entry) => [entry.StartTime, entry.EndTime])).toEqual([[at(9), at(10, 1)], [at(10, 1), at(11)]]);
		for (const half of halves) {
			expect(half.Description).toBe(description);
			expect(half.Tags.map((entryTag) => entryTag.Id)).toEqual([tag.Id]);
		}
	});

	test("the whole split can be made from the keyboard", async ({ page, nav, api, request }) => {
		const { date, at } = pastDay(20);
		const bucket = await api.createBucket();
		const description = `Keyboard ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: at(9), endTime: at(11), description });

		await nav.open(`/day/${date}`);
		await page.getByRole("button", { name: `Split entry ${bucket.Code} ${description}` }).press("Enter");
		const dialog = page.getByRole("dialog", { name: "Split entry" });
		await expect(dialog).toBeVisible();

		// Enter does nothing while the point is outside the entry.
		const hour = dialog.getByRole("spinbutton", { name: /^hour/ });
		for (let presses = 0; presses < 2; presses++) await hour.press("ArrowUp");
		await expect(dialog.getByText("The split point must be inside the entry.")).toBeVisible();
		await hour.press("Enter");
		await expect(dialog).toBeVisible();

		await hour.press("ArrowDown");
		await dialog.getByRole("spinbutton", { name: /^minute/ }).press("ArrowDown");
		await expect(dialog.getByText("The split point must be inside the entry.")).toBeVisible();
		await hour.press("ArrowDown");
		await expect(dialog.getByText("Becomes 1 h 59 min + 1 min")).toBeVisible();
		await hour.press("Enter");

		await expect(dialog).toBeHidden();
		await expect(page.getByRole("link").filter({ hasText: description }).first()).toBeVisible();
		await expect.poll(async () => (await entriesOf(request, date, bucket.Id)).map((entry) => [entry.StartTime, entry.EndTime]))
			.toEqual([[at(9), at(10, 59)], [at(10, 59), at(11)]]);
	});

	test("an entry deleted elsewhere is reported, and leaves the list", async ({ page, nav, api, request }) => {
		const { date, at } = pastDay(19);
		const bucket = await api.createBucket();
		const description = `Gone ${uniqueSuffix()}`;
		const id = await api.createEntry({ bucketId: bucket.Id, startTime: at(9), endTime: at(10) + 18, description });

		await nav.open(`/day/${date}`);
		await page.getByRole("button", { name: `Split entry ${bucket.Code} ${description}` }).click();
		const dialog = page.getByRole("dialog", { name: "Split entry" });
		// A stopped timer's entry has seconds, and the split point is held to them.
		await expect(dialog.getByText(/9:00:00\sAM → .*10:00:18\sAM/)).toBeVisible();
		await request.post("/api/entry/delete", { data: { id } });
		await dialog.getByRole("button", { name: "Split", exact: true }).click();

		await expect(page.getByText("Couldn't split entry", { exact: true })).toBeVisible();
		await expect(dialog).toBeHidden();
		await expect(page.getByRole("link").filter({ hasText: description })).toHaveCount(0);
	});
});
