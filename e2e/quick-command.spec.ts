import { accountNow, uniqueSuffix } from "./support/data";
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
		page.getByText("Entry created", { exact: true }).first(),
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
				page.getByText("Entry created", { exact: true }).first(),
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
