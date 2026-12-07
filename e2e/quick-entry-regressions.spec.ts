import type { EntryView } from "../shared/types/view/EntryView";
import { ACCOUNT_TIMEZONE, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";
import { open as openHydrated } from "./support/nav";

test("DASH-5: Quick entry on a device whose clock runs ahead does not log time in the future", async ({ page, nav, api }) => {
	const bucket = await api.createBucket();
	await page.clock.setFixedTime(new Date(Date.now() + 2 * 3600_000));
	await nav.open("/dashboard");
	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await expect(command).toBeEnabled();
	await command.fill(`${bucket.Code} 30m`);
	await expect(dialog.getByRole("status")).toContainText(`Log 0h 30m to ${bucket.Code}`);

	const sent = page.waitForResponse((response) => response.url().endsWith("/api/entry/create"));
	await command.press("Enter");
	const response = await sent;
	const body = response.request().postDataJSON() as { startTime: number; endTime: number };
	const serverNow = Math.floor(Date.now() / 1000);
	expect(body.endTime, "the logged entry's end, against the real time").toBeLessThanOrEqual(serverNow);
	expect(body.endTime).toBeGreaterThan(serverNow - 60);
	expect(body.endTime - body.startTime).toBe(1800);
	expect(await response.json()).toMatchObject({ Success: true });
});

test("DASH-13: the shortcut that opened Quick entry closes it again @mobile", async ({ page, nav }) => {
	await nav.open("/dashboard");
	await page.keyboard.press("ControlOrMeta+k");
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	await expect(dialog.getByRole("combobox", { name: "Command" })).toBeFocused();
	await page.keyboard.press("ControlOrMeta+k");
	await expect(dialog).toBeHidden();
});

test("a future-end refusal recalibrates the server clock without closing Quick Entry", async ({ page, nav, api }) => {
	const bucket = await api.createBucket();
	await nav.open("/dashboard");
	// The first clock sample comes from a server whose clock is ahead of the
	// server that handles the write. Subsequent reads get the correct sample.
	await page.route("**/api/flow/current", async (route) => {
		const response = await route.fetch();
		const current = await response.json() as { ServerTime: number };
		await route.fulfill({ response, json: { ...current, ServerTime: current.ServerTime + 7200 } });
	}, { times: 1 });
	await page.getByRole("button", { name: "Quick entry", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "Quick entry" });
	const command = dialog.getByRole("combobox", { name: "Command" });
	await command.fill(`${bucket.Code} 30m`);
	await command.press("Enter");
	await expect(dialog.getByRole("alert")).toContainText("The entry ends in the future");
	await command.press("Enter");
	await expect(dialog).toBeHidden();
});

test("USE2-11: simultaneous identical Quick Entry submissions from Desktop and Phone must not create duplicate entries", async ({
	browser,
	baseURL,
	api,
	page: desktop,
	workerIp,
}) => {
	const storageState = await desktop.context().storageState();
	const phoneCtx = await browser.newContext({
		baseURL,
		storageState,
		timezoneId: ACCOUNT_TIMEZONE,
		viewport: { width: 390, height: 844 },
		extraHTTPHeaders: { "x-forwarded-for": workerIp },
	});
	const phone = await phoneCtx.newPage();
	try {
		const bucket = await api.createBucket();
		const tag = await api.createTag();
		await openHydrated(desktop, "/dashboard");
		await openHydrated(phone, "/dashboard");

		await desktop.getByRole("button", { name: "Quick entry" }).click();
		await phone.getByRole("button", { name: "Quick entry" }).click();
		const dInput = desktop.locator('[role="dialog"] input[role="combobox"]');
		const pInput = phone.locator('[role="dialog"] input[role="combobox"]');
		await expect(dInput).toBeEnabled();
		await expect(pInput).toBeEnabled();

		const description = `Standup sync ref-${uniqueSuffix()}`;
		const cmd = `${bucket.Code} 30m yesterday 9am #${tag.Code} ${description}`;
		await dInput.fill(cmd);
		await pInput.fill(cmd);
		await expect(desktop.locator('[role="dialog"] button:has-text("Execute")')).toBeEnabled();
		await expect(phone.locator('[role="dialog"] button:has-text("Execute")')).toBeEnabled();

		const [dRes, pRes] = await Promise.all([
			Promise.all([
				desktop.waitForResponse((r) => r.url().endsWith("/api/entry/create")),
				desktop.locator('[role="dialog"] button:has-text("Execute")').click(),
			]),
			Promise.all([
				phone.waitForResponse((r) => r.url().endsWith("/api/entry/create")),
				phone.locator('[role="dialog"] button:has-text("Execute")').click(),
			]),
		]);
		expect(dRes[0].ok()).toBe(true);
		expect(pRes[0].ok()).toBe(true);
		const [desktopResult, phoneResult] = await Promise.all([dRes[0].json(), pRes[0].json()]);
		expect(desktopResult).toMatchObject({ Success: true, ResponseObject: expect.any(Number) });
		expect(phoneResult).toMatchObject({ Success: true, ResponseObject: desktopResult.ResponseObject });

		const entries = (await (
			await desktop.request.get("/api/entry/summary", {
				params: { startTime: 1, endTime: Math.floor(Date.now() / 1000) + 86400, minimumDuration: 0 },
			})
		).json()) as EntryView[];
		const matching = entries.filter((e) => e.Description === description);

		expect(matching).toHaveLength(1);
		expect(matching[0]?.Tags).toMatchObject([{ Id: tag.Id }]);
	} finally {
		await phoneCtx.close();
	}
});
