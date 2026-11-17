import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test as base, expect, request as playwrightRequest, type Page } from "@playwright/test";
import type { IActionResult } from "../../shared/types/view/interfaces/IActionResult";
import type { NewApiKeyView } from "../../shared/types/view/NewApiKeyView";
import { Api } from "./api";
import { ACCOUNT_TIMEZONE, uniqueSuffix } from "./data";
import { recordHydrationMismatches } from "./hydration";
import { Nav } from "./nav";

export { expect };

/** The account a worker signs up once and then uses for every test it runs. */
export interface Account {
	username: string;
	email: string;
	password: string;
	/** A full-access key, for API-assisted setup. */
	apiKey: string;
	/** Playwright storage state holding the account's session cookie. */
	storageStatePath: string;
}

interface WorkerFixtures {
	/** The client IP this worker presents; see `TRUSTED_PROXIES` in `environment.ts`. */
	workerIp: string;
	account: Account;
}

interface TestFixtures {
	api: Api;
	nav: Nav;
	/**
	 * Fails the test when Vue reports a hydration mismatch on any page it
	 * opened. Off by default; a spec opts in with
	 * `test.use({ failOnHydrationMismatch: true })`. See support/hydration.ts
	 * for what each build reports.
	 */
	failOnHydrationMismatch: boolean;
}

/** The address global setup published; the fixtures turn it into Playwright's `baseURL`. */
function baseUrlFromSetup(): string {
	const baseUrl = process.env.E2E_BASE_URL;
	if (baseUrl == null || baseUrl === "") {
		throw new Error("E2E_BASE_URL is not set: the suite has to be started by `playwright test`, so that global setup runs.");
	}
	return baseUrl;
}

/**
 * Signs up through the same endpoint the form posts to, keeps the session
 * cookie it sets, and mints an API key on that session.
 *
 * Once per worker rather than per test: signup allows five attempts an hour per
 * client IP, and a test that ran out of them would fail with a rate-limit
 * message that has nothing to do with the test. Each worker also gets its own
 * client IP (below) so workers cannot spend each other's budget.
 */
async function signUp(baseUrl: string, workerIp: string, workerIndex: number, storageStatePath: string): Promise<Account> {
	const context = await playwrightRequest.newContext({ baseURL: baseUrl, extraHTTPHeaders: { "x-forwarded-for": workerIp } });

	try {
		const suffix = uniqueSuffix();
		const account = {
			username: `Worker ${workerIndex} ${suffix}`,
			email: `worker-${workerIndex}-${suffix}@e2e.test`,
			password: `e2e-password-${suffix}`,
		};

		const signup = (await (
			await context.post("/api/auth/signup", {
				data: { ...account, retypePassword: account.password, timezone: ACCOUNT_TIMEZONE },
			})
		).json()) as IActionResult<null>;
		if (!signup.Success) {
			throw new Error(`Signup for ${account.email} was rejected: ${signup.Message}`);
		}

		const key = (await (
			await context.post("/api/user/newApiKey", { data: { name: "e2e setup", permission: "edit" } })
		).json()) as IActionResult<NewApiKeyView | null>;
		if (!key.Success || key.ResponseObject == null) {
			throw new Error(`Could not create an API key: ${key.Message}`);
		}

		await mkdir(dirname(storageStatePath), { recursive: true });
		await context.storageState({ path: storageStatePath });

		return { ...account, apiKey: key.ResponseObject.Key, storageStatePath };
	} finally {
		await context.dispose();
	}
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
	// Playwright's fixture signature; an empty pattern is how a fixture with
	// no dependencies is written.
	// eslint-disable-next-line no-empty-pattern
	baseURL: async ({}, use) => {
		await use(baseUrlFromSetup());
	},

	workerIp: [
		// eslint-disable-next-line no-empty-pattern
		async ({}, use, workerInfo) => {
			await use(`10.0.${workerInfo.workerIndex % 256}.1`);
		},
		{ scope: "worker" },
	],

	// Every request the browser (and the `request` fixture) makes carries the
	// worker's client IP, which the server believes because its direct peer is
	// loopback and `TRUSTED_PROXIES=loopback`.
	extraHTTPHeaders: async ({ workerIp }, use) => {
		await use({ "x-forwarded-for": workerIp });
	},

	account: [
		async ({ workerIp }, use, workerInfo) => {
			const statePath = join(workerInfo.project.outputDir, ".auth", `worker-${workerInfo.workerIndex}.json`);
			await use(await signUp(baseUrlFromSetup(), workerIp, workerInfo.workerIndex, statePath));
		},
		{ scope: "worker" },
	],

	// Signed in by default. A test about signing in opts out with
	// `test.use({ storageState: { cookies: [], origins: [] } })`.
	storageState: async ({ account }, use) => {
		await use(account.storageStatePath);
	},

	api: async ({ account, baseURL, extraHTTPHeaders }, use) => {
		const context = await playwrightRequest.newContext({
			baseURL,
			extraHTTPHeaders: { ...extraHTTPHeaders, Authorization: account.apiKey },
		});
		await use(new Api(context));
		await context.dispose();
	},

	nav: async ({ page }, use) => {
		await use(new Nav(page));
	},

	failOnHydrationMismatch: [false, { option: true }],

	// The same page, listened to from before the test's first `goto` when the
	// spec opted in, and checked once the test is done with it.
	page: async ({ page, failOnHydrationMismatch }, use) => {
		if (!failOnHydrationMismatch) {
			await use(page);
			return;
		}

		const stopRecording = recordHydrationMismatches(page);
		await use(page);
		expect(stopRecording(), "Vue reported hydration mismatches").toEqual([]);
	},
});

export type { Page };
