import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "./support/fixtures";

/**
 * The subscription pages (#133). The app under test has no Paddle settings, as
 * a self-hosted one doesn't, so what it shows then is tested for real. What a
 * configured instance shows is driven with answers made in the browser, and a
 * stand-in for Paddle.js; nothing here reaches Paddle.
 */

const OPEN = { Enabled: true, CheckoutOpen: true, PortalOpen: true, ClientToken: "test_token", Sandbox: true };
const NOT_SUBSCRIBED = { Status: null, PaidThrough: null, CancelsAt: null, ResumesAt: null, Complimentary: false, ComplimentaryUntil: null, Entitled: false };
const ACTIVE = { ...NOT_SUBSCRIBED, Status: "active", PaidThrough: Date.UTC(2027, 11, 15, 17), Entitled: true };

/** Paddle.js, as far as the page uses it: opens the checkout `_ptxn` names, and lets the test end it. */
const PADDLE_JS = `
	window.Paddle = {
		Environment: { set: (name) => { window.paddleEnvironment = name; } },
		Initialize: (options) => {
			window.paddleOptions = JSON.parse(JSON.stringify(options));
			window.paddleEvent = (name) => options.eventCallback({ name });
			window.paddleOpened = [new URL(location.href).searchParams.get("_ptxn")];
			options.eventCallback({ name: "checkout.loaded" });
		},
		Checkout: { open: ({ transactionId }) => { window.paddleOpened.push(transactionId); window.paddleEvent("checkout.loaded"); } },
	};
`;

async function configureBilling(page: Page, subscription: object) {
	await page.route("**/api/billing/config", (route) => route.fulfill({ json: OPEN }));
	await page.route("**/api/billing/subscription", (route) => route.fulfill({ json: subscription }));
	await page.route("https://cdn.paddle.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: PADDLE_JS }));
}

/** A client-side navigation, so that the page asks for its data in the browser, where it can be answered. */
async function push(page: Page, path: string) {
	await page.evaluate((to) => (window as unknown as { useNuxtApp: () => { $router: { push: (path: string) => Promise<void> } } }).useNuxtApp().$router.push(to), path);
}

const paddleGlobal = (page: Page, name: string) => page.evaluate((key) => (window as unknown as Record<string, unknown>)[key], name);

async function expectAccessible(page: Page, within: string) {
	const { violations } = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
		.include(within)
		.analyze();
	expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
}

test.describe("without Paddle configured", () => {
	test("settings show no subscription and the checkout page sells nothing", async ({ page, nav }) => {
		await nav.open("/settings");
		await expect(page.getByText("Delete Account").first()).toBeVisible();
		await expect(page.getByRole("heading", { name: "Subscription" })).toHaveCount(0);

		await nav.open("/checkout?_ptxn=txn_1");
		await expect(page.getByText("Subscriptions aren't available on this server.")).toBeVisible();
	});

	test("the endpoints refuse, and stored state still decides", async ({ page, nav }) => {
		await nav.open("/dashboard");
		const post = (path: string) => page.evaluate(async (url) => (await fetch(url, { method: "POST" })).json(), path);
		expect(await post("/api/billing/checkout")).toMatchObject({ Success: false, Message: "Subscriptions aren't available on this server." });
		expect(await post("/api/billing/portal")).toMatchObject({ Success: false });
	});
});

test.describe("with Paddle configured", () => {
	test("a user starts a checkout from settings @mobile", async ({ page, nav }) => {
		await configureBilling(page, NOT_SUBSCRIBED);
		await page.route("**/api/billing/checkout", (route) =>
			route.fulfill({ json: { Success: true, Message: "Checkout ready", ResponseObject: { TransactionId: "txn_1" } } }));

		await nav.open("/dashboard");
		await nav.to("Settings");
		const section = page.getByRole("region", { name: "Subscription" });
		await expect(section).toContainText("Not subscribed");
		await expect(section).toContainText("$25 per year");
		await expect(section.getByRole("button", { name: "Manage Subscription" })).toHaveCount(0);
		await expectAccessible(page, "#subscription");

		await section.getByRole("button", { name: "Subscribe" }).click();
		await page.waitForURL("**/checkout?_ptxn=txn_1");
	});

	test("the checkout page opens the transaction for the account's own customer @mobile", async ({ page, nav }) => {
		await configureBilling(page, ACTIVE);
		await nav.open("/dashboard");
		await push(page, "/checkout?_ptxn=txn_1");

		await expect(page.getByText("Complete your payment in the checkout window.")).toBeVisible();
		expect(await paddleGlobal(page, "paddleEnvironment")).toBe("sandbox");
		expect(await paddleGlobal(page, "paddleOptions")).toMatchObject({
			token: "test_token",
			checkout: { settings: { allowLogout: false, successUrl: new URL("/settings?checkout=complete", page.url()).href } },
		});
		await expectAccessible(page, "main");

		await page.evaluate(() => (window as unknown as { paddleEvent: (name: string) => void }).paddleEvent("checkout.closed"));
		await page.getByRole("button", { name: "Open checkout again" }).click();
		expect(await paddleGlobal(page, "paddleOpened")).toEqual(["txn_1", "txn_1"]);

		// Leaving by any link loads a new page, without Paddle's script.
		await page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: "Contact" }).click();
		await page.waitForURL("**/contact");
		expect(await paddleGlobal(page, "Paddle")).toBeUndefined();
	});

	test("a checkout that can't load says so", async ({ page, nav }) => {
		await configureBilling(page, NOT_SUBSCRIBED);
		await page.route("https://cdn.paddle.com/**", (route) => route.abort());
		await nav.open("/dashboard");
		await push(page, "/checkout?_ptxn=txn_1");
		await expect(page.getByRole("alert")).toContainText("The checkout couldn't be opened.");
	});

	test("after paying, settings wait for the webhook", async ({ page, nav }) => {
		await configureBilling(page, NOT_SUBSCRIBED);
		await nav.open("/dashboard");
		await push(page, "/settings?checkout=complete");
		const section = page.getByRole("region", { name: "Subscription" });
		await expect(section.getByRole("status")).toContainText("Waiting for Paddle to confirm");
		await expect(section.getByRole("button", { name: "Subscribe" })).toHaveCount(0);

		await page.route("**/api/billing/subscription", (route) => route.fulfill({ json: ACTIVE }));
		await expect(section.getByRole("status")).toContainText("Your subscription is set up.");
		await expect(section).toContainText("Paid through December 15, 2027");
	});

	test("a subscription this account has no record of leads to the portal", async ({ page, nav }) => {
		await configureBilling(page, NOT_SUBSCRIBED);
		await page.route("**/api/billing/checkout", (route) =>
			route.fulfill({ json: { Success: false, Message: "There is already a subscription.", ResponseObject: { TransactionId: null, Refusal: "already_subscribed" } } }));
		await nav.open("/dashboard");
		await nav.to("Settings");
		const section = page.getByRole("region", { name: "Subscription" });
		await section.getByRole("button", { name: "Subscribe" }).click();
		await expect(section.getByRole("alert")).toContainText("There is already a subscription.");
		await expect(section.getByRole("button", { name: "Manage Subscription" })).toBeVisible();
	});

	test("a subscriber manages the plan in Paddle's portal, and a refusal is shown", async ({ page, nav }) => {
		await configureBilling(page, ACTIVE);
		let answer: object = { Success: false, Message: "Paddle can't be reached right now.", ResponseObject: null };
		await page.route("**/api/billing/portal", (route) => route.fulfill({ json: answer }));
		await page.route("https://customer-portal.paddle.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Portal</h1>" }));

		await nav.open("/dashboard");
		await nav.to("Settings");
		const section = page.getByRole("region", { name: "Subscription" });
		await expect(section.getByRole("button", { name: "Subscribe" })).toHaveCount(0);
		await section.getByRole("button", { name: "Manage Subscription" }).click();
		await expect(section.getByRole("alert")).toContainText("Paddle can't be reached right now.");
		await expectAccessible(page, "#subscription");

		answer = { Success: true, Message: "Portal ready", ResponseObject: { Url: "https://customer-portal.paddle.com/cpl_1" } };
		await section.getByRole("button", { name: "Manage Subscription" }).click();
		await page.waitForURL("https://customer-portal.paddle.com/cpl_1");
	});

	test("the pricing page sends a signed-in user to their settings", async ({ page, nav }) => {
		await configureBilling(page, NOT_SUBSCRIBED);
		await nav.open("/dashboard");
		await push(page, "/pricing");
		const plan = page.getByRole("region", { name: "TimeHex hosted" });
		await expect(plan).not.toContainText("aren't open yet");
		await plan.getByRole("link", { name: "Go to subscription settings" }).click();
		await expect(page.getByRole("region", { name: "Subscription" })).toBeInViewport();
	});
});
