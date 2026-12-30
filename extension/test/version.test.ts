import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { refreshCache } from "../lib/account";
import { connectWithApiKey, startConnect } from "../lib/connect";
import { runTriggers } from "../lib/runner";
import { accountItem, cacheItem, localTriggersItem, pendingConnectItem } from "../lib/storage";
import { saveTrigger, syncTriggers } from "../lib/triggers";
import { BUILT_FOR_API_VERSION, OLDEST_SERVER_API_VERSION, versionMismatch } from "../lib/version";
import { fakeServer } from "./fakeServer";
import { definition, flow } from "./helpers";

const SERVER = "https://timehex.example.com";
const TOO_NEW = { ApiVersion: 99, MinimumClientApiVersion: BUILT_FOR_API_VERSION + 1 };

async function signIn() {
	await accountItem.setValue({ server: SERVER, apiKey: "key-1", keyId: 5, clientName: "Test", connectedAt: 0 });
}

const paths = (server: ReturnType<typeof fakeServer>) => server.calls.map((call) => call.path);

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("versionMismatch", () => {
	it("needs both numbers to fit", () => {
		expect(versionMismatch(SERVER, { ApiVersion: OLDEST_SERVER_API_VERSION, MinimumClientApiVersion: 1 })).toBeNull();
		expect(versionMismatch(SERVER, { ApiVersion: 99, MinimumClientApiVersion: BUILT_FOR_API_VERSION })).toBeNull();
		expect(versionMismatch(SERVER, TOO_NEW)).toContain("extension store");
		expect(versionMismatch(SERVER, { ApiVersion: 0, MinimumClientApiVersion: 0 }))
			.toContain(`API version ${OLDEST_SERVER_API_VERSION} or later, and timehex.example.com is older than that`);
	});
});

describe("signing in", () => {
	it("refuses a server that doesn't fit before opening it or sending it a key", async () => {
		const server = fakeServer();
		server.state.version = null;
		const create = vi.spyOn(fakeBrowser.tabs, "create");

		await expect(startConnect(SERVER)).rejects.toThrow("API version");
		await expect(connectWithApiKey(SERVER, "key-1")).rejects.toThrow("API version");

		expect(create).not.toHaveBeenCalled();
		expect(await pendingConnectItem.getValue()).toBeNull();
		expect(server.calls.every((call) => call.authorization == null)).toBe(true);
	});
});

describe("while signed in", () => {
	it("asks a server that doesn't fit for nothing else until it does", async () => {
		const server = fakeServer({ flow: flow() });
		await signIn();
		server.state.version = TOO_NEW;

		const found = await refreshCache({ flow: true, version: true });
		expect(found?.mismatch).toContain("no longer works");
		expect(found?.error).toBe(found?.mismatch);
		expect(found?.flow).toBeNull();

		server.calls.length = 0;
		await refreshCache({ flow: true, force: true });
		expect(await syncTriggers()).toBe(false);
		await expect(saveTrigger({ name: "New", enabled: true, scope: "synced", definition: definition({}) }, null)).rejects.toThrow("no longer works");
		expect(paths(server)).toEqual(["/api/version"]);

		server.state.version = { ApiVersion: BUILT_FOR_API_VERSION, MinimumClientApiVersion: 1 };
		const updated = await refreshCache({ flow: true });
		expect(updated).toMatchObject({ mismatch: null, error: null });
		expect(updated?.flow?.IsRunning).toBe(true);
	});

	it("neither blocks nor unblocks when the version can't be read", async () => {
		const server = fakeServer({ flow: flow() });
		await signIn();
		// A proxy whose TimeHex is restarting answers 404 to everything.
		server.state.version = null;
		server.state.healthy = false;
		expect(await refreshCache({ flow: true, force: true })).toMatchObject({ mismatch: null, error: null });

		server.state.version = TOO_NEW;
		await refreshCache({ version: true });
		server.state.version = null;
		expect((await refreshCache({ version: true }))?.mismatch).toContain("no longer works");
	});

	it.each(["earlier", "later"])("keeps what the later of two overlapping reads found when the %s one answers last", async (last) => {
		const server = fakeServer();
		await signIn();
		const answer = server.fetchMock.getMockImplementation()!;
		const release: Array<() => void> = [];
		server.fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
			const response = await answer(input, init);
			await new Promise<void>((resolve) => release.push(resolve));
			return response;
		});

		const first = refreshCache({ version: true });
		await vi.waitFor(() => expect(release).toHaveLength(1));
		await new Promise((resolve) => setTimeout(resolve, 5));
		server.state.version = TOO_NEW;
		const second = refreshCache({ version: true });
		await vi.waitFor(() => expect(release).toHaveLength(2));
		const order = last === "earlier" ? [1, 0] : [0, 1];
		for (const index of order) {
			release[index]!();
			await [first, second][index];
			await new Promise((resolve) => setTimeout(resolve, 5));
		}

		expect((await cacheItem.getValue())?.mismatch).toContain("no longer works");
	});

	it("leaves the timer alone, saying why, and still runs tab actions", async () => {
		vi.spyOn(fakeBrowser.tabs, "update").mockResolvedValue({} as never);
		vi.spyOn(fakeBrowser.tabs, "get").mockResolvedValue({ id: 1, url: "https://www.youtube.com/" } as never);
		const server = fakeServer({ flow: flow() });
		server.state.version = TOO_NEW;
		await signIn();
		await localTriggersItem.setValue([{
			Id: "away",
			Name: "away",
			Enabled: true,
			Position: 0,
			Definition: definition({ actions: [{ type: "stopTimer", bucketIds: [] }, { type: "redirect", url: "https://timehex.net/" }] }),
			CreatedAt: 0,
			UpdatedAt: 0,
		}]);

		const report = await runTriggers([{ triggerId: "away", event: "open", tabId: 1, url: "https://www.youtube.com/", from: null }]);

		expect(report.errors).toEqual([expect.stringContaining("no longer works")]);
		expect(paths(server)).not.toContain("/api/flow/stop");
		expect(fakeBrowser.tabs.update).toHaveBeenCalled();
	});
});
