import { accountNow, accountTime, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

test("quick entry logs a tagged entry with a preview and Enter @mobile", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const tag = await api.createTag();
	const note = `Command note${uniqueSuffix()}`;
	await nav.open("/dashboard");
	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeEnabled();
	await command.fill(
		`${bucket.Code.toLowerCase()} 1h30m yesterday 9am #${tag.Code.toLowerCase()} ${note}`,
	);
	await expect(dialog.getByRole("status")).toContainText(
		`Log 1h 30m to ${bucket.Code}`,
	);
	await expect(dialog.getByRole("status")).toContainText("09:00");
	await command.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(
		page.getByText("Entry saved", { exact: true }).first(),
	).toBeVisible();
	await nav.open(`/day/${accountNow().minus({ days: 1 }).toISODate()}`);
	await expect(page.getByText(note, { exact: true })).toBeVisible();
	await expect(page.getByText(tag.Code, { exact: true }).first()).toBeVisible();
});

test("quick entry starts, switches with tags, stops and navigates @mobile", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const next = await api.createBucket();
	const tag = await api.createTag();
	await nav.open("/goals");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	const opener = page.getByRole("button", { name: "Quick entry", exact: true });
	await opener.click();
	await expect(command).toBeEnabled();
	await command.fill(`start ${bucket.Code}`);
	await command.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.locator("header")).toContainText(bucket.Code);

	// Wait for a distinct epoch second so the split banks positive elapsed time.
	await page.waitForFunction(
		(started) => Math.floor(Date.now() / 1000) > started,
		Math.floor(Date.now() / 1000),
	);
	await opener.click();
	await expect(command).toBeEnabled();
	await command.fill(`switch ${next.Code} #${tag.Code}`);
	await command.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.locator("header")).toContainText(next.Code);
	await expect(page.locator("header")).toContainText(tag.Code);
	await opener.click();
	await expect(command).toBeEnabled();
	await command.fill("stop");
	await command.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.locator("header")).toContainText("Nothing running");
	await opener.click();
	await expect(command).toBeEnabled();
	await command.fill("go month");
	await command.press("Enter");
	await page.waitForURL("**/monthreport");
});

test("quick entry suggestions, errors, Escape and focus return @mobile", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	await nav.open("/dashboard");
	const opener = page.getByRole("button", { name: "Quick entry", exact: true });
	await opener.focus();
	await opener.press("Enter");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeFocused();
	await expect(command).toBeEnabled();
	await command.fill(bucket.Code);
	await command.press("ArrowDown");
	await expect(command).toHaveAttribute("aria-activedescendant", /.+/);
	await command.press("Tab");
	await expect(command).toHaveValue(`"${bucket.Code}" `);
	await command.fill(`${bucket.Code} 1h tomorrow`);
	await expect(dialog.getByRole("alert")).toContainText("Unexpected");
	await expect(dialog.getByRole("button", { name: "Execute" })).toBeDisabled();
	await command.press("Escape");
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();
});

test("both command shortcuts work on signed-in public pages", async ({
	page,
	nav,
}) => {
	await nav.open("/apidocumentation");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	for (const modifier of ["Control", "Meta"]) {
		await page.keyboard.press(`${modifier}+k`);
		await expect(
			dialog.getByRole("combobox", { name: "Command" }),
		).toBeEnabled();
		await page.keyboard.press("Escape");
		await expect(dialog).toBeHidden();
	}
});

test("late command responses survive closing and reopening @mobile", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	await nav.open("/dashboard");
	const opener = page.getByRole("button", { name: "Quick entry", exact: true });
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	for (const success of [false, true]) {
		let release!: () => void;
		let received!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const requested = new Promise<void>((resolve) => {
			received = resolve;
		});
		await page.route("**/api/entry/create", async (route) => {
			received();
			await gate;
			await route.fulfill({
				json: {
					Success: success,
					Message: "Delayed refusal",
					ResponseObject: null,
				},
			});
		});
		await opener.click();
		await expect(command).toBeEnabled();
		await command.fill(`${bucket.Code} 30m`);
		await command.press("Enter");
		await requested;
		await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
		await expect(dialog).toBeHidden();
		if (success) await opener.click();
		release();
		if (success) {
			await expect(
				page.getByText("Entry saved", { exact: true }).first(),
			).toBeVisible();
			await expect(dialog).toBeVisible();
			await expect(command).toBeEnabled();
			await expect(command).toHaveValue("");
			await command.press("Escape");
		} else {
			await expect(
				page.getByText("Delayed refusal", { exact: true }).first(),
			).toBeVisible();
		}
		await page.unroute("**/api/entry/create");
	}
});

test("reopened command reloads timer context after a late success @mobile", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	await nav.open("/dashboard");
	let running = false;
	await page.route("**/api/flow/current", (route) =>
		route.fulfill({
			json: {
				IsRunning: running,
				StartTime: running ? Math.floor(Date.now() / 1000) - 60 : null,
				ServerTime: Math.floor(Date.now() / 1000),
			},
		}),
	);
	let release!: () => void;
	let received!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const requested = new Promise<void>((resolve) => {
		received = resolve;
	});
	await page.route("**/api/flow/new", async (route) => {
		received();
		await gate;
		running = true;
		await route.fulfill({
			json: { Success: true, Message: "Started", ResponseObject: null },
		});
	});
	const opener = page.getByRole("button", { name: "Quick entry", exact: true });
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await opener.click();
	await expect(command).toBeEnabled();
	await command.fill(`start ${bucket.Code}`);
	await command.press("Enter");
	await requested;
	await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(dialog).toBeHidden();
	await opener.click();
	// The reopened dialog initially reads the pre-command timer state.
	await expect(
		dialog.getByText("Loading buckets, tags and account timezone…"),
	).toBeHidden();
	release();
	await expect(command).toBeEnabled();
	await command.fill(`switch ${bucket.Code}`);
	await expect(dialog.getByRole("status")).toContainText(
		`Switch to ${bucket.Code}`,
	);
	await command.press("Escape");
});

test("a timer started elsewhere after Quick entry opened is not replaced unseen", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const elsewhere = await api.createBucket();
	await nav.open("/dashboard");
	const opener = page.getByRole("button", { name: "Quick entry", exact: true });
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await opener.click();
	await expect(command).toBeEnabled();
	await command.fill(`start ${bucket.Code}`);
	await expect(dialog.getByRole("status")).toContainText(
		`Start tracking ${bucket.Code}`,
	);

	// Another device starts a timer while the preview still says "Start".
	await api.startFlow({
		bucketId: elsewhere.Id,
		startTime: Math.floor(Date.now() / 1000) - 60,
	});
	try {
		await command.press("Enter");
		await expect(dialog.getByRole("alert")).toContainText(
			"Your timer changed in another tab or on another device",
		);
		await expect(dialog.getByRole("status")).toContainText(
			`Switch to ${bucket.Code}`,
		);
		await expect(page.locator("header")).toContainText(elsewhere.Code);

		// Pressing Enter again does what the new preview says.
		await command.press("Enter");
		await expect(dialog).toBeHidden();
		await expect(page.locator("header")).toContainText(bucket.Code);
	} finally {
		await api.discardFlow(bucket.Id);
	}
});

test("time logged from Quick entry shows on the Month Report without a reload", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket({ name: `Logged ${uniqueSuffix()}` });
	await nav.open("/monthreport");
	await expect(page.getByText("Bucket Summaries")).toBeVisible();
	const row = page.getByRole("row", { name: bucket.Name });
	await expect(row).toHaveCount(0);

	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeEnabled();
	await command.fill(`${bucket.Code} 1h`);
	await command.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(row.getByRole("cell").first()).toHaveText("1");
});

test("the dialog stays above the pinned header on a short screen @mobile", async ({
	page,
	nav,
}) => {
	// A 1280x720 window zoomed to 400%: the centred dialog reaches the top of
	// the screen, where the header is pinned. The dialog has no z-index of its
	// own: Nuxt UI makes the app root `isolate`, so the header's z-10 only
	// counts inside the app, and the dialog, portalled after the root, paints
	// above it. Without that isolation the header covers the dialog's title.
	await nav.open("/dashboard");
	await page.setViewportSize({ width: 320, height: 180 });
	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	await expect(dialog.getByRole("combobox", { name: "Command" })).toBeEnabled();
	// An open dialog turns off pointer events outside it, and elementFromPoint
	// skips such elements: put them back on the header so it can be hit.
	await page.locator("header").evaluate((header) => {
		header.style.pointerEvents = "auto";
	});
	for (const control of [
		dialog.getByRole("heading", { name: "Quick entry" }),
		dialog.getByRole("button", { name: "Close" }),
	]) {
		// On a screen this short the dialog scrolls as one piece, and opens at its input.
		await control.scrollIntoViewIfNeeded();
		const onTop = await control.evaluate((element) => {
			const { x, y, width, height } = element.getBoundingClientRect();
			const hit = document.elementFromPoint(x + width / 2, y + height / 2);
			return hit != null && element.closest("[role=dialog]")!.contains(hit);
		});
		expect(onTop).toBe(true);
	}
});

test("closing returns focus to the header button even when the click did not focus it", async ({
	page,
	nav,
}) => {
	await nav.open("/dashboard");
	const opener = page.getByRole("button", { name: "Quick entry", exact: true });
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	// Safari does not focus a button it clicks; a dispatched click doesn't either.
	await opener.dispatchEvent("click");
	await expect(command).toBeFocused();
	await command.press("Escape");
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();
});

test("an older heatmap answer arriving after a write does not replace the new one", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket({ name: `Heat ${uniqueSuffix()}` });
	// Use a past month so recent entries from other tests sharing this
	// account cannot win the heatmap cells. It also avoids midnight and DST.
	const date = "2020-02-15";
	await page.addInitScript((date) => {
		const [year, month] = date.split("-");
		sessionStorage.setItem("monthlyReportCurrentYear", year!);
		sessionStorage.setItem("monthlyReportCurrentMonth", month!);
	}, date);
	// Hold the first heatmap answer, read before the write, until the
	// refreshed one has landed.
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let fetched!: () => void;
	const staleRead = new Promise<void>((resolve) => {
		fetched = resolve;
	});
	let delivered!: () => void;
	const staleDelivered = new Promise<void>((resolve) => {
		delivered = resolve;
	});
	let first = true;
	await page.route("**/api/entry/heatmap**", async (route) => {
		if (!first) return route.continue();
		first = false;
		const response = await route.fetch();
		fetched();
		await gate;
		await route.fulfill({ response });
		delivered();
	});

	await nav.open("/monthreport");
	await page.getByRole("button", { name: "Hourly Activity Heatmap" }).click();
	await staleRead;

	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeEnabled();
	await command.fill(`${bucket.Code} 1h ${date} noon`);
	await command.press("Enter");
	await expect(dialog).toBeHidden();
	const cells = page.getByRole("button", { name: new RegExp(`: ${bucket.Name}$`) });
	await expect(cells.first()).toBeVisible();

	release();
	await staleDelivered;
	await page.evaluate(
		() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
	);
	await expect(cells.first()).toBeVisible();
});

test("a refresh after Quick entry keeps a dashboard edit whose save is still in flight", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const widgets = await api.getWidgets();
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let posted!: () => void;
	const saving = new Promise<void>((resolve) => {
		posted = resolve;
	});
	let stored!: () => void;
	const saved = new Promise<void>((resolve) => {
		stored = resolve;
	});
	try {
		await nav.open("/dashboard");
		await page.route("**/api/dashboard/widgets", async (route) => {
			if (route.request().method() !== "POST") return route.continue();
			posted();
			await gate;
			await route.continue();
			stored();
		});
		const goalWidgets = page.getByRole("heading", { level: 2, name: "Goal Progress" });
		const before = await goalWidgets.count();
		await page.getByRole("button", { name: "Customize" }).click();
		await page.getByRole("button", { name: "Add widget" }).click();
		await page
			.getByRole("dialog", { name: "Add a widget" })
			.getByRole("button", { name: "Goal Progress" })
			.click();
		await expect(goalWidgets).toHaveCount(before + 1);
		await saving;

		// The refresh reads the layout before the held save lands.
		const refetched = page.waitForResponse(
			(response) =>
				response.url().includes("/api/dashboard/widgets") &&
				response.request().method() === "GET",
		);
		await page.keyboard.press("ControlOrMeta+k");
		const dialog = page.getByRole("dialog", { name: "Quick entry" });
		const command = dialog.getByRole("combobox", { name: "Command" });
		await expect(command).toBeEnabled();
		await command.fill(`${bucket.Code} 30m`);
		await command.press("Enter");
		await expect(dialog).toBeHidden();
		await refetched;
		await page.evaluate(
			() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
		);
		await expect(goalWidgets).toHaveCount(before + 1);

		release();
		await saved;
		await page.getByRole("button", { name: "Done" }).click();
	} finally {
		release();
		await page.unroute("**/api/dashboard/widgets");
		await api.setWidgets(widgets);
	}
});

test("a refusal that lands after the dialog was reopened shows as a toast, not in the new dialog", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const elsewhere = await api.createBucket();
	await nav.open("/dashboard");
	const opener = page.getByRole("button", { name: "Quick entry", exact: true });
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await opener.click();
	await expect(command).toBeEnabled();
	await command.fill(`start ${bucket.Code}`);
	await expect(dialog.getByRole("status")).toContainText("Start tracking");

	await api.startFlow({ bucketId: elsewhere.Id, startTime: Math.floor(Date.now() / 1000) - 60 });
	// Hold the page refresh the refusal makes, so the dialog can be closed
	// and reopened before the refusal is shown.
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let refreshing!: () => void;
	const refreshStarted = new Promise<void>((resolve) => {
		refreshing = resolve;
	});
	await page.route("**/api/dashboard/widgets", async (route) => {
		if (route.request().method() !== "GET") return route.continue();
		refreshing();
		await gate;
		await route.continue();
	});
	try {
		await command.press("Enter");
		await refreshStarted;
		await command.press("Escape");
		await expect(dialog).toBeHidden();
		await opener.click();
		await expect(command).toBeEnabled();
		release();

		// The toast region, not the hidden copy a screen reader announces.
		const notice = page
			.getByLabel(/^Notifications/)
			.getByText(/Your timer changed in another tab/);
		await expect(notice).toBeVisible();
		await expect(dialog.getByText(/Your timer changed in another tab/)).toHaveCount(0);
		await command.press("Escape");
	} finally {
		release();
		await page.unroute("**/api/dashboard/widgets");
		await api.discardFlow(elsewhere.Id);
	}
});

test("a matching entry logged from Quick entry shows in the Entry Query on screen", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	// Letters first: a word starting with a digit reads as a time.
	const description = `Requery Q${uniqueSuffix()}`;
	await api.createEntry({
		bucketId: bucket.Id,
		startTime: accountTime(0, 0, 0),
		endTime: accountTime(0, 0, 1),
		description,
	});
	await nav.open("/entryquery");
	await page.getByLabel("Description").fill(description);
	await page.getByRole("button", { name: "Query" }).click();
	await expect(page.getByText("Total Entries:")).toContainText("1");

	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeEnabled();
	await command.fill(`${bucket.Code} 1m ${description}`);
	await command.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.getByText("Total Entries:")).toContainText("2");
});

test("the Enter that confirms an IME candidate does not run the command", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	await nav.open("/dashboard");
	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeEnabled();
	await command.fill(`${bucket.Code} 30m`);
	await expect(dialog.getByRole("button", { name: "Execute" })).toBeEnabled();
	// What Safari sends for it: isComposing false, keyCode 229. A synthetic
	// event has no default action, so whether it was cancelled is the check.
	const cancelled = await command.evaluate((input) => {
		const event = new KeyboardEvent("keydown", {
			key: "Enter",
			keyCode: 229,
			bubbles: true,
			cancelable: true,
		});
		input.dispatchEvent(event);
		return event.defaultPrevented;
	});
	expect(cancelled).toBe(true);
	await expect(dialog).toBeVisible();
	await command.press("Escape");
});

test("a held Enter does not run a command it has just completed", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	await nav.open("/dashboard");
	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeEnabled();
	await command.fill(`${bucket.Code} 30m`);
	await expect(dialog.getByRole("button", { name: "Execute" })).toBeEnabled();
	// The auto-repeat of an Enter whose first press inserted a suggestion.
	const cancelled = await command.evaluate((input) => {
		const event = new KeyboardEvent("keydown", {
			key: "Enter",
			repeat: true,
			bubbles: true,
			cancelable: true,
		});
		input.dispatchEvent(event);
		return event.defaultPrevented;
	});
	expect(cancelled).toBe(true);
	await command.press("Escape");
});

test("a refresh brings in a layout saved in another tab when nothing here is unsaved", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const widgets = await api.getWidgets();
	try {
		await nav.open("/dashboard");
		const bucketTotals = page.getByRole("heading", { level: 2, name: "Bucket Totals" });
		const before = await bucketTotals.count();
		// Another tab adds a widget.
		await api.setWidgets([...widgets, { widgetType: "bucket-totals", config: null }]);

		await page.keyboard.press("ControlOrMeta+k");
		const dialog = page.getByRole("dialog", { name: "Quick entry" });
		const command = dialog.getByRole("combobox", { name: "Command" });
		await expect(command).toBeEnabled();
		await command.fill(`${bucket.Code} 30m`);
		await command.press("Enter");
		await expect(dialog).toBeHidden();
		await expect(bucketTotals).toHaveCount(before + 1);
	} finally {
		await api.setWidgets(widgets);
	}
});

test("a dashboard refresh recovers when a saved layout's response was lost", async ({ page, nav, api }) => {
	const bucket = await api.createBucket();
	const before = await api.getWidgets();
	const widgetUrl = "**/api/dashboard/widgets";
	try {
		await api.setWidgets([]);
		await nav.open("/dashboard");
		await page.route(widgetUrl, async (route) => {
			if (route.request().method() !== "POST") return route.continue();
			const saved = await route.fetch();
			expect(await saved.json()).toMatchObject({ Success: true });
			await route.fulfill({ status: 503, body: "Response lost" });
		});
		await page.getByRole("button", { name: "Customize" }).click();
		await page.getByRole("button", { name: "Add widget" }).click();
		await page.getByRole("dialog", { name: "Add a widget" }).getByRole("button", { name: "Goal Progress" }).click();
		await expect(page.getByText("Couldn't save your dashboard", { exact: true })).toBeVisible();
		await expect.poll(() => api.getWidgets()).toMatchObject([{ widgetType: "day-goal-progress" }]);
		await page.getByRole("button", { name: "Done" }).click();

		const refreshWithEntry = async () => {
			const read = page.waitForResponse((response) => response.url().endsWith("/api/dashboard/widgets") && response.request().method() === "GET" && response.ok());
			await page.keyboard.press("ControlOrMeta+k");
			const dialog = page.getByRole("dialog", { name: "Quick entry" });
			const command = dialog.getByRole("combobox", { name: "Command" });
			await expect(command).toBeEnabled();
			await command.fill(`${bucket.Code} 30m`);
			await command.press("Enter");
			await expect(dialog).toBeHidden();
			await read;
		};

		// A successful read confirms the lost response covered the local edit.
		await refreshWithEntry();
		await api.setWidgets([{ widgetType: "bucket-totals", config: null }]);
		await refreshWithEntry();
		await expect(page.getByRole("heading", { name: "Bucket Totals", level: 2 })).toBeVisible();
	} finally {
		await page.unroute(widgetUrl);
		await api.setWidgets(before);
	}
});

test("after a failed query, a refresh reruns the query whose results are on screen", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const shown = `Shown Q${uniqueSuffix()}`;
	await api.createEntry({
		bucketId: bucket.Id,
		startTime: accountTime(0, 0, 0),
		endTime: accountTime(0, 0, 1),
		description: shown,
	});
	await nav.open("/entryquery");
	// A results column has a "Description" checkbox too.
	const description = page.getByRole("textbox", { name: "Description" });
	await description.fill(shown);
	await page.getByRole("button", { name: "Query", exact: true }).click();
	await expect(page.getByText("Total Entries:")).toContainText("1");

	// A second query fails; the first one's results stay on screen.
	await page.route("**/api/query/custom**", (route) =>
		route.fulfill({ status: 500, json: { statusMessage: "Query failed" } }),
	);
	await description.fill(`Other Q${uniqueSuffix()}`);
	await page.getByRole("button", { name: "Query", exact: true }).click();
	await expect(page.getByText("Couldn't run query").first()).toBeVisible();
	await page.unroute("**/api/query/custom**");

	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeEnabled();
	await command.fill(`${bucket.Code} 1m ${shown}`);
	await command.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.getByText("Total Entries:")).toContainText("2");
});

test("removing a widget saves even when it brings back the layout last loaded", async ({
	page,
	nav,
	api,
}) => {
	const widgets = await api.getWidgets();
	const saved = () =>
		page.waitForResponse(
			(response) =>
				response.url().includes("/api/dashboard/widgets") &&
				response.request().method() === "POST",
		);
	try {
		// One widget, so the layout the page loads is not the empty one.
		await api.setWidgets([{ widgetType: "current-flow", config: null }]);
		await nav.open("/dashboard");
		const bucketTotals = page.getByRole("heading", { level: 2, name: "Bucket Totals" });
		await page.getByRole("button", { name: "Customize" }).click();

		let save = saved();
		await page.getByRole("button", { name: "Add widget" }).click();
		await page
			.getByRole("dialog", { name: "Add a widget" })
			.getByRole("button", { name: "Bucket Totals" })
			.click();
		await expect(bucketTotals).toHaveCount(1);
		await save;

		// Back to the layout the page loaded with: still an edit.
		save = saved();
		await page
			.getByRole("button", { name: "Remove Bucket Totals widget" })
			.click();
		await expect(bucketTotals).toHaveCount(0);
		await save;
		await page.getByRole("button", { name: "Done" }).click();

		await nav.open("/dashboard");
		await expect(page.getByRole("button", { name: "Customize" })).toBeVisible();
		await expect(bucketTotals).toHaveCount(0);
	} finally {
		await api.setWidgets(widgets);
	}
});

test("a refresh while a new query is in flight keeps that query's answer", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const first = `First Q${uniqueSuffix()}`;
	const second = `Second Q${uniqueSuffix()}`;
	for (const [description, count] of [
		[first, 1],
		[second, 2],
	] as const)
		for (let i = 0; i < count; i++)
			await api.createEntry({
				bucketId: bucket.Id,
				startTime: accountTime(0, 0, i),
				endTime: accountTime(0, 0, i + 1),
				description,
			});
	await nav.open("/entryquery");
	const description = page.getByRole("textbox", { name: "Description" });
	const query = page.getByRole("button", { name: "Query", exact: true });
	await description.fill(first);
	await query.click();
	await expect(page.getByText("Total Entries:")).toContainText("1");

	// Hold the second query's first request while a write refreshes the page.
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let held!: () => void;
	const holding = new Promise<void>((resolve) => {
		held = resolve;
	});
	let firstOfSecond = true;
	await page.route("**/api/query/custom**", async (route) => {
		const asked = new URL(route.request().url()).searchParams.get("description");
		if (asked !== second || !firstOfSecond) return route.continue();
		firstOfSecond = false;
		held();
		await gate;
		await route.continue();
	});
	try {
		await description.fill(second);
		await query.click();
		await holding;

		await page.keyboard.press("ControlOrMeta+k");
		const dialog = page.getByRole("dialog", { name: "Quick entry" });
		const command = dialog.getByRole("combobox", { name: "Command" });
		await expect(command).toBeEnabled();
		await command.fill(`${bucket.Code} 1m Unrelated`);
		await command.press("Enter");
		await expect(dialog).toBeHidden();

		release();
		await expect(page.getByText("Total Entries:")).toContainText("2");
	} finally {
		release();
		await page.unroute("**/api/query/custom**");
	}
});

test("a refresh with the layout unchanged leaves a collapsed widget collapsed", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const widgets = await api.getWidgets();
	try {
		await api.setWidgets([{ widgetType: "bucket-totals", config: null }]);
		await nav.open("/dashboard");
		const title = page.getByRole("button", { name: "Bucket Totals" });
		await title.click();
		await expect(title).toHaveAttribute("aria-expanded", "false");

		const refetched = page.waitForResponse(
			(response) =>
				response.url().includes("/api/dashboard/widgets") &&
				response.request().method() === "GET",
		);
		await page.keyboard.press("ControlOrMeta+k");
		const dialog = page.getByRole("dialog", { name: "Quick entry" });
		const command = dialog.getByRole("combobox", { name: "Command" });
		await expect(command).toBeEnabled();
		await command.fill(`${bucket.Code} 30m`);
		await command.press("Enter");
		await expect(dialog).toBeHidden();
		await refetched;
		await page.evaluate(
			() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
		);
		await expect(title).toHaveAttribute("aria-expanded", "false");
	} finally {
		await api.setWidgets(widgets);
	}
});

test("the query stays loading until the newest request settles", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const first = `First Q${uniqueSuffix()}`;
	const second = `Second Q${uniqueSuffix()}`;
	await api.createEntry({
		bucketId: bucket.Id,
		startTime: accountTime(0, 0, 0),
		endTime: accountTime(0, 0, 1),
		description: first,
	});
	await nav.open("/entryquery");
	const description = page.getByRole("textbox", { name: "Description" });
	const query = page.getByRole("button", { name: "Query", exact: true });
	await description.fill(first);
	await query.click();
	await expect(page.getByText("Total Entries:")).toContainText("1");

	// The second query's request, then the refresh's rerun of it, both held.
	const arrived: Promise<void>[] = [];
	const settled: Promise<void>[] = [];
	const signals = [0, 1].map(() => {
		let reached!: () => void;
		let done!: () => void;
		arrived.push(new Promise((resolve) => (reached = resolve)));
		settled.push(new Promise((resolve) => (done = resolve)));
		return { reached, done };
	});
	const releases = [0, 1].map(() => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		return { gate, release };
	});
	let seen = 0;
	await page.route("**/api/query/custom**", async (route) => {
		const asked = new URL(route.request().url()).searchParams.get("description");
		if (asked !== second || seen > 1) return route.continue();
		const index = seen++;
		signals[index]!.reached();
		await releases[index]!.gate;
		await route.continue();
		signals[index]!.done();
	});
	try {
		await description.fill(second);
		await query.click();
		await arrived[0];

		await page.keyboard.press("ControlOrMeta+k");
		const dialog = page.getByRole("dialog", { name: "Quick entry" });
		const command = dialog.getByRole("combobox", { name: "Command" });
		await expect(command).toBeEnabled();
		await command.fill(`${bucket.Code} 1m Unrelated`);
		await command.press("Enter");
		await expect(dialog).toBeHidden();
		await arrived[1];

		// The older request finishes while the newer one is still out.
		releases[0]!.release();
		await settled[0];
		await page.evaluate(
			() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
		);
		await expect(query).toBeDisabled();

		releases[1]!.release();
		await expect(query).toBeEnabled();
	} finally {
		for (const { release } of releases) release();
		await page.unroute("**/api/query/custom**");
	}
});

test("a save queued on a dashboard left behind lands before the one returned to reads its layout", async ({
	page,
	nav,
	api,
}) => {
	const widgets = await api.getWidgets();
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let firstPost = true;
	const addWidget = async (name: string) => {
		await page.getByRole("button", { name: "Add widget" }).click();
		await page
			.getByRole("dialog", { name: "Add a widget" })
			.getByRole("button", { name })
			.click();
	};
	try {
		await api.setWidgets([{ widgetType: "current-flow", config: null }]);
		await nav.open("/dashboard");
		// The first save is held; the second queues behind it.
		await page.route("**/api/dashboard/widgets", async (route) => {
			if (route.request().method() !== "POST" || !firstPost) return route.continue();
			firstPost = false;
			await gate;
			await route.continue();
		});
		await page.getByRole("button", { name: "Customize" }).click();
		await addWidget("Bucket Totals");
		await expect(page.getByRole("heading", { level: 2, name: "Bucket Totals" })).toHaveCount(1);
		await page.waitForTimeout(800);
		await addWidget("Goals");
		await expect(page.getByRole("heading", { level: 2, name: "Goals" })).toHaveCount(1);
		await page.waitForTimeout(800);

		// Leave and come back while both saves are still out.
		await nav.to("Tags");
		await expect(page).toHaveURL(/\/tags$/);
		await page.getByRole("link", { name: "Dashboard", exact: true }).filter({ visible: true }).first().click();
		await page.waitForTimeout(500);
		release();

		await expect(page.getByRole("heading", { level: 2, name: "Goals" })).toHaveCount(1);
		await page.getByRole("button", { name: "Customize" }).click();
		const saved = page.waitForResponse(
			(response) =>
				response.url().includes("/api/dashboard/widgets") &&
				response.request().method() === "POST",
		);
		await addWidget("Hourly Heatmap");
		await saved;
		await page.getByRole("button", { name: "Done" }).click();

		const types = (await api.getWidgets()).map((widget) => widget.widgetType);
		expect(types).toEqual(["current-flow", "bucket-totals", "goals-progress", "hourly-heatmap"]);
	} finally {
		release();
		await page.unroute("**/api/dashboard/widgets");
		await api.setWidgets(widgets);
	}
});

test("an edit whose save is still waiting is on the dashboard returned to", async ({
	page,
	nav,
	api,
}) => {
	const widgets = await api.getWidgets();
	const addWidget = async (name: string) => {
		await page.getByRole("button", { name: "Add widget" }).click();
		await page
			.getByRole("dialog", { name: "Add a widget" })
			.getByRole("button", { name })
			.click();
	};
	// The save waits 600 ms after an edit, and a slow run could take longer
	// than that to leave and come back. While `holdSave` is set, a 600 ms timer
	// never fires, so only leaving the page can send the save. (Stopping the
	// page's whole clock stalls the route change as well.)
	await page.addInitScript(() => {
		const later = window.setTimeout.bind(window);
		const held = window as Window & { holdSave?: boolean };
		window.setTimeout = ((handler: TimerHandler, timeout?: number, ...rest: unknown[]) =>
			held.holdSave && timeout === 600 ? later(() => {}, 0) : later(handler, timeout, ...rest)) as typeof window.setTimeout;
	});
	const holdSave = (hold: boolean) =>
		page.evaluate((value) => {
			(window as Window & { holdSave?: boolean }).holdSave = value;
		}, hold);
	try {
		await api.setWidgets([{ widgetType: "current-flow", config: null }]);
		await nav.open("/dashboard");
		await page.getByRole("button", { name: "Customize" }).click();
		await holdSave(true);
		await addWidget("Bucket Totals");
		await expect(page.getByRole("heading", { level: 2, name: "Bucket Totals" })).toHaveCount(1);

		const sentOnLeaving = page.waitForRequest(
			(request) => request.url().includes("/api/dashboard/widgets") && request.method() === "POST",
			{ timeout: 5_000 },
		);
		await nav.to("Tags");
		await sentOnLeaving;
		await holdSave(false);
		await expect(page).toHaveURL(/\/tags$/);
		await nav.to("Dashboard");
		await expect(page).toHaveURL(/\/dashboard$/);
		await expect(page.getByRole("heading", { level: 2, name: "Bucket Totals" })).toHaveCount(1);

		// An edit on it saves both, rather than the layout from before the first.
		await page.getByRole("button", { name: "Customize" }).click();
		const saved = page.waitForResponse(
			(response) =>
				response.url().includes("/api/dashboard/widgets") &&
				response.request().method() === "POST",
		);
		await addWidget("Goals");
		await saved;
		await page.getByRole("button", { name: "Done" }).click();
		const types = (await api.getWidgets()).map((widget) => widget.widgetType);
		expect(types).toEqual(["current-flow", "bucket-totals", "goals-progress"]);
	} finally {
		await api.setWidgets(widgets);
	}
});

test("when the rerun of a query in flight fails, the query on screen is rerun", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	const shown = `Shown Q${uniqueSuffix()}`;
	const failing = `Failing Q${uniqueSuffix()}`;
	await api.createEntry({
		bucketId: bucket.Id,
		startTime: accountTime(0, 0, 0),
		endTime: accountTime(0, 0, 1),
		description: shown,
	});
	await nav.open("/entryquery");
	const description = page.getByRole("textbox", { name: "Description" });
	const query = page.getByRole("button", { name: "Query", exact: true });
	await description.fill(shown);
	await query.click();
	await expect(page.getByText("Total Entries:")).toContainText("1");

	// The new query's first request is held; every request for it fails.
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let held!: () => void;
	const holding = new Promise<void>((resolve) => {
		held = resolve;
	});
	let first = true;
	await page.route("**/api/query/custom**", async (route) => {
		const asked = new URL(route.request().url()).searchParams.get("description");
		if (asked !== failing) return route.continue();
		if (first) {
			first = false;
			held();
			await gate;
		}
		// The held one is released while the test cleans up, after its route
		// may already be gone.
		await route.fulfill({ status: 500, json: { statusMessage: "Query failed" } }).catch(() => {});
	});
	try {
		await description.fill(failing);
		await query.click();
		await holding;

		await page.keyboard.press("ControlOrMeta+k");
		const dialog = page.getByRole("dialog", { name: "Quick entry" });
		const command = dialog.getByRole("combobox", { name: "Command" });
		await expect(command).toBeEnabled();
		await command.fill(`${bucket.Code} 1m ${shown}`);
		await command.press("Enter");
		await expect(dialog).toBeHidden();
		await expect(page.getByText("Total Entries:")).toContainText("2");
	} finally {
		release();
		await page.unroute("**/api/query/custom**");
	}
});

test("the heatmap keeps loading until its newest request settles", async ({
	page,
	nav,
	api,
}) => {
	const bucket = await api.createBucket();
	// The first heatmap request and the refresh's rerun, both held.
	const holds = [0, 1].map(() => {
		let release!: () => void;
		let reached!: () => void;
		let done!: () => void;
		return {
			gate: new Promise<void>((resolve) => (release = resolve)),
			arrived: new Promise<void>((resolve) => (reached = resolve)),
			settled: new Promise<void>((resolve) => (done = resolve)),
			release: () => release(),
			reached: () => reached(),
			done: () => done(),
		};
	});
	let seen = 0;
	await page.route("**/api/entry/heatmap**", async (route) => {
		if (seen > 1) return route.continue();
		const hold = holds[seen++]!;
		hold.reached();
		await hold.gate;
		// An empty answer, as the first one would be for a range with no time.
		await route.fulfill({ json: { Buckets: [], Combined: [], Weekly: [] } });
		hold.done();
	});
	try {
		await nav.open("/monthreport");
		await page.getByRole("button", { name: "Hourly Activity Heatmap" }).click();
		await holds[0]!.arrived;

		await page.keyboard.press("ControlOrMeta+k");
		const dialog = page.getByRole("dialog", { name: "Quick entry" });
		const command = dialog.getByRole("combobox", { name: "Command" });
		await expect(command).toBeEnabled();
		await command.fill(`${bucket.Code} 30m`);
		await command.press("Enter");
		await expect(dialog).toBeHidden();
		await holds[1]!.arrived;

		holds[0]!.release();
		await holds[0]!.settled;
		await page.evaluate(
			() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
		);
		// Still loading: not "nothing tracked" from the answer that was dropped.
		await expect(page.getByText("No time tracked in this range.")).toHaveCount(0);
		holds[1]!.release();
		await expect(page.getByText("No time tracked in this range.")).toBeVisible();
	} finally {
		for (const hold of holds) hold.release();
		await page.unroute("**/api/entry/heatmap**");
	}
});
