import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetAccount, readCache, refreshCache, storeFlow } from "../lib/account";
import { syncTriggers } from "../lib/triggers";
import { accountItem, cacheItem, type AccountCache } from "../lib/storage";
import { flow } from "./helpers";
import { fakeServer } from "./fakeServer";

const SERVER = "https://timehex.example.com";

async function signIn(apiKey: string) {
	await accountItem.setValue({ server: SERVER, apiKey, keyId: 5, clientName: "Test", connectedAt: 0 });
}

/** Holds every request for `path` until `release()`, so a test can change things while it is on its way. */
function holdRequests(server: ReturnType<typeof fakeServer>, path: string) {
	const answer = server.fetchMock.getMockImplementation()!;
	let release!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	let asked = false;
	server.fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
		if (new URL(input).pathname === path) {
			asked = true;
			await held;
		}
		return answer(input, init);
	});
	return { release, asked: () => asked };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("refreshCache", () => {
	it("keeps a timer change stored while the refresh was on its way", async () => {
		const server = fakeServer({ flow: flow() });
		await signIn("key-1");
		const hold = holdRequests(server, "/api/flow/current");

		const refreshing = refreshCache({ flow: true, today: true, catalog: true, force: true });
		await vi.waitFor(() => expect(hold.asked()).toBe(true));
		await new Promise((resolve) => setTimeout(resolve, 5));
		// The popup stops the timer; the refresh's answer, asked for before, still says it runs.
		await storeFlow(flow({ IsRunning: false, StartTime: null, TimeBucketId: null, Tags: [] }));
		hold.release();

		const cache = await refreshing;
		expect(cache?.flow?.IsRunning).toBe(false);
		expect(cache?.todayAt).toBe(0);
		expect(cache?.buckets.map((bucket) => bucket.Code)).toEqual(["LSR"]);
		expect((await cacheItem.getValue())?.flow?.IsRunning).toBe(false);
	});

	it("reads today's goals and percentage, rounded so a finished day is 100", async () => {
		const server = fakeServer();
		server.state.percentage = 99.99999999999999;
		await signIn("key-1");

		const cache = await refreshCache({ today: true });
		expect(cache?.today).toEqual({ Goals: [], Percentage: 100 });
		expect(server.calls.map((call) => call.path).sort()).toEqual(["/api/composite/percentage", "/api/goal/progress", "/api/version"]);
	});

	it("fetches what a cache stored by an earlier version lacks", async () => {
		fakeServer();
		await signIn("key-1");
		const { today: _today, todayAt: _todayAt, ...older } = await readCache((await accountItem.getValue())!);
		await cacheItem.setValue(older as AccountCache);

		expect((await refreshCache({ today: true }))?.today).toEqual({ Goals: [], Percentage: 10 });
	});

	it("reads the account's clock setting, and takes a server without one, or with one it doesn't know, as automatic", async () => {
		const server = fakeServer();
		await signIn("key-1");
		expect((await refreshCache({ catalog: true, force: true }))?.clockFormat).toBe("automatic");

		server.state.settings = { ClockFormat: "24_hour" };
		expect((await refreshCache({ catalog: true, force: true }))?.clockFormat).toBe("24_hour");

		server.state.settings = { ClockFormat: "sundial" };
		expect((await refreshCache({ catalog: true, force: true }))?.clockFormat).toBe("automatic");
	});

	it("signs out when the server refuses the key in use", async () => {
		fakeServer();
		await signIn("revoked");

		expect(await refreshCache({ flow: true, force: true })).toBeNull();
		expect(await accountItem.getValue()).toBeNull();
	});

	it("leaves alone an account that replaced the one a late 401 was for", async () => {
		const server = fakeServer();
		await signIn("revoked");
		const hold = holdRequests(server, "/api/flow/current");

		const refreshing = refreshCache({ flow: true, force: true });
		await vi.waitFor(() => expect(hold.asked()).toBe(true));
		await signIn("key-2");
		hold.release();

		expect(await refreshing).toBeNull();
		expect((await accountItem.getValue())?.apiKey).toBe("key-2");
	});
});

describe("forgetAccount", () => {
	it("forgets the account it was given only while the browser is still signed in with it", async () => {
		await signIn("key-2");
		await forgetAccount({ server: SERVER, apiKey: "key-1", keyId: 5, clientName: "Test", connectedAt: 0 });
		expect((await accountItem.getValue())?.apiKey).toBe("key-2");

		await forgetAccount({ server: SERVER, apiKey: "key-2", keyId: 5, clientName: "Test", connectedAt: 0 });
		expect(await accountItem.getValue()).toBeNull();
	});

	it("is not reached by a trigger sync's late 401 for an old key", async () => {
		const server = fakeServer();
		await signIn("revoked");
		const hold = holdRequests(server, "/api/trigger/all");

		const syncing = syncTriggers();
		await vi.waitFor(() => expect(hold.asked()).toBe(true));
		await signIn("key-2");
		hold.release();

		expect(await syncing).toBe(false);
		expect((await accountItem.getValue())?.apiKey).toBe("key-2");
	});
});
