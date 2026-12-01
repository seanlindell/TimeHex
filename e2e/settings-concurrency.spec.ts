import { randomInt } from "node:crypto";
import { request as playwrightRequest, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { test, expect } from "./support/fixtures";
import { ACCOUNT_TIMEZONE, uniqueSuffix } from "./support/data";
import { open as openHydrated } from "./support/nav";
import type { IActionResult } from "../shared/types/view/interfaces/IActionResult";
import type { NewApiKeyView } from "../shared/types/view/NewApiKeyView";
import type { SettingsView } from "../shared/types/view/SettingsView";
import type { UserTimezoneView } from "../shared/types/view/UserTimezoneView";

interface IsolatedAccount {
	password: string;
	ip: string;
	cookies: Awaited<ReturnType<APIRequestContext["storageState"]>>["cookies"];
	ios: APIRequestContext;
	dispose: () => Promise<void>;
}

let ipCounter = 1;

async function createIsolatedAccount(baseURL: string, label: string): Promise<IsolatedAccount> {
	const suffix = uniqueSuffix();
	const n = ipCounter++;
	const ip = `10.${randomInt(1, 250)}.${(process.pid + n) % 250}.${randomInt(1, 250)}`;
	const signupCtx = await playwrightRequest.newContext({
		baseURL,
		extraHTTPHeaders: { "x-forwarded-for": ip },
	});

	const email = `${label}-${suffix}@usage2.test`;
	const password = `Usage2Pass!${suffix}`;
	const signup = (await (
		await signupCtx.post("/api/auth/signup", {
			data: {
				username: `${label}-${suffix}`,
				email,
				password,
				retypePassword: password,
				timezone: ACCOUNT_TIMEZONE,
			},
		})
	).json()) as IActionResult<null>;
	expect(signup.Success, `Signup failed: ${signup.Message}`).toBe(true);

	const keyRes = (await (
		await signupCtx.post("/api/user/newApiKey", {
			data: { name: "ios-client", permission: "edit" },
		})
	).json()) as IActionResult<NewApiKeyView | null>;
	expect(keyRes.Success).toBe(true);
	const apiKey = keyRes.ResponseObject!.Key;

	const state = await signupCtx.storageState();
	await signupCtx.dispose();

	const ios = await playwrightRequest.newContext({
		baseURL,
		extraHTTPHeaders: {
			"x-forwarded-for": ip,
			Authorization: apiKey,
		},
	});

	return {
		password,
		ip,
		cookies: state.cookies,
		ios,
		dispose: async () => {
			await ios.dispose();
		},
	};
}

async function openDeviceContext(
	browser: Browser,
	baseURL: string,
	acc: IsolatedAccount,
	viewport: { width: number; height: number },
): Promise<{ context: BrowserContext; page: Page }> {
	const context = await browser.newContext({
		baseURL,
		timezoneId: ACCOUNT_TIMEZONE,
		locale: "en-US",
		viewport,
		extraHTTPHeaders: { "x-forwarded-for": acc.ip },
	});
	await context.addCookies(acc.cookies);
	const page = await context.newPage();
	return { context, page };
}

test("USE2-2: saving an unrelated setting in a stale /settings tab must not revert another device's timezone change", async ({
	browser,
	baseURL,
}) => {
	const acc = await createIsolatedAccount(baseURL!, "use2-2");
	const { context: desktopCtx, page: desktop } = await openDeviceContext(browser, baseURL!, acc, { width: 1280, height: 800 });
	try {
		await openHydrated(desktop, "/settings");
		await expect(desktop.getByRole("heading", { name: "Settings" })).toBeVisible();

		// Phone / iOS changes the account timezone to Pacific/Auckland while Desktop has /settings open.
		const tzRes = (await (await acc.ios.post("/api/user/timezone", { data: { timezoneName: "Pacific/Auckland" } })).json()) as IActionResult<null>;
		expect(tzRes.Success).toBe(true);

		// The other device also updates the email while the desktop still shows the old one.
		const email = `updated-${uniqueSuffix()}@usage2.test`;
		const emailResponse = await acc.ios.post("/api/user/settings", {
			data: { partial: true, email, currentPassword: acc.password },
		});
		expect(await emailResponse.json()).toMatchObject({ Success: true });

		// Desktop edits only Username.
		await desktop.getByLabel("Username").fill("desktop-renamed");
		const saveResp = desktop.waitForResponse((r) => r.url().endsWith("/api/user/settings") && r.request().method() === "POST");
		await desktop.getByRole("button", { name: "Save" }).click();
		expect(await (await saveResp).json()).toMatchObject({ Success: true });

		const settingsAfter = (await (await acc.ios.get("/api/user/settings")).json()) as SettingsView;
		expect(settingsAfter).toMatchObject({ Username: "desktop-renamed", Email: email });
		const tzAfter = (await (await acc.ios.get("/api/user/timezone")).json()) as UserTimezoneView;
		expect(tzAfter.TimezoneName).toBe("Pacific/Auckland");
	} finally {
		await desktopCtx.close();
		await acc.dispose();
	}
});
