import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { runTriggers } from "../lib/runner";
import { accountItem, activityItem, localTriggersItem, runtimeItem } from "../lib/storage";
import type { TriggerDefinition } from "../../shared/triggers/definition";
import { definition, flow } from "./helpers";
import { fakeServer } from "./fakeServer";

const SERVER = "https://timehex.example.com";

async function keepLocally(...triggers: Array<{ id: string; definition: TriggerDefinition; enabled?: boolean }>) {
	await localTriggersItem.setValue(triggers.map((trigger, position) => ({
		Id: trigger.id,
		Name: trigger.id,
		Enabled: trigger.enabled ?? true,
		Position: position,
		Definition: trigger.definition,
		CreatedAt: 0,
		UpdatedAt: 0,
	})));
}

const open = (triggerId: string, tabId = 1) => ({ triggerId, event: "open" as const, tabId, url: "https://www.youtube.com/watch?v=1", from: "https://example.com/" });

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("runTriggers", () => {
	beforeEach(() => {
		vi.spyOn(fakeBrowser.tabs, "update").mockResolvedValue({} as never);
		vi.spyOn(fakeBrowser.tabs, "remove").mockResolvedValue();
		vi.spyOn(fakeBrowser.tabs, "get").mockImplementation(async (tabId) => ({ id: tabId, url: "https://www.youtube.com/watch?v=1" }) as never);
	});

	it("leaves a tab alone once it has moved to a page the trigger is not for", async () => {
		await keepLocally({ id: "close", definition: definition({ actions: [{ type: "closeTab" }] }) });
		vi.mocked(fakeBrowser.tabs.get).mockResolvedValue({ id: 21, url: "https://example.org/form" } as never);

		expect((await runTriggers([open("close", 21)])).skipped).toEqual(["close: closeTab"]);
		expect(fakeBrowser.tabs.remove).not.toHaveBeenCalled();
	});

	it("redirects without an account, and skips its timer action", async () => {
		const server = fakeServer();
		await keepLocally({ id: "away", definition: definition({ actions: [{ type: "redirect", url: "https://timehex.net/dashboard" }, { type: "startTimer", bucketId: 3 }] }) });

		const report = await runTriggers([open("away")]);

		expect(fakeBrowser.tabs.update).toHaveBeenCalledWith(1, { url: "https://timehex.net/dashboard" });
		expect(report).toMatchObject({ fired: ["away"], skipped: ["away: startTimer"], errors: [] });
		expect(server.calls).toEqual([]);
	});

	it("does not fire on conditions it cannot check", async () => {
		await keepLocally({
			id: "goals",
			definition: definition({
				conditions: { type: "group", match: "all", conditions: [{ type: "dayCompletion", compare: "under", percent: 100 }] },
				actions: [{ type: "closeTab" }],
			}),
		});

		expect((await runTriggers([open("goals")])).fired).toEqual([]);
		expect(fakeBrowser.tabs.remove).not.toHaveBeenCalled();
	});

	it("sends a paused tab to the pause page, with the way back", async () => {
		await keepLocally({ id: "pause", definition: definition({ actions: [{ type: "pause", continueMinutes: 5 }] }) });

		await runTriggers([open("pause")]);

		const target = new URL(vi.mocked(fakeBrowser.tabs.update).mock.calls[0]![1]!.url!);
		expect(target.pathname).toBe("/pause.html");
		expect(Object.fromEntries(target.searchParams)).toEqual({
			trigger: "pause",
			name: "pause",
			url: "https://www.youtube.com/watch?v=1",
			continue: "5",
			from: "https://example.com/",
		});
	});

	it("starts a timer guarded by the one it read, then goes back to it", async () => {
		const server = fakeServer({ flow: flow({ StartTime: 1_799_999_000, TimeBucketId: 8, Tags: [2], Description: "Writing" }) });
		await accountItem.setValue({ server: SERVER, apiKey: "key", keyId: 1, clientName: "Test", connectedAt: 0 });
		await keepLocally(
			{ id: "start", definition: definition({ cooldownMinutes: 5 }) },
			{ id: "back", definition: definition({ event: "close", actions: [{ type: "restoreTimer" }] }) },
		);

		await runTriggers([open("start")]);

		const start = server.calls.find((call) => call.path === "/api/flow/new")!;
		expect(start.body).toEqual({ timeBucketId: 3, expectedStartTime: 1_799_999_000 });
		expect((await runtimeItem.getValue()).lastStarted).toMatchObject({
			triggerId: "start",
			startedStartTime: 1_800_001_000,
			previous: { bucketId: 8, tagIds: [2], description: "Writing" },
		});

		// Its cooldown keeps it from firing again straight away.
		await runTriggers([open("start")]);
		expect(server.calls.filter((call) => call.path === "/api/flow/new")).toHaveLength(1);

		await runTriggers([{ triggerId: "back", event: "close", tabId: 1, url: "https://youtube.com/" }]);
		expect(server.calls.filter((call) => call.path === "/api/flow/new").at(-1)!.body).toEqual({
			timeBucketId: 8,
			newTags: [2],
			description: "Writing",
			expectedStartTime: 1_800_001_000,
		});
		expect((await runtimeItem.getValue()).lastStarted).toBeNull();
	});

	it("does not take a timer another client switched to for the one it started", async () => {
		const server = fakeServer({ flow: flow({ TimeBucketId: 8 }) });
		await accountItem.setValue({ server: SERVER, apiKey: "key", keyId: 1, clientName: "Test", connectedAt: 0 });
		await keepLocally({ id: "start", definition: definition() });
		const answer = server.fetchMock.getMockImplementation()!;
		server.fetchMock.mockImplementation(async (input, init) => {
			const response = await answer(input, init);
			if (new URL(String(input)).pathname === "/api/flow/new") server.state.flow = flow({ TimeBucketId: 9, StartTime: 1_900_000_000 });
			return response;
		});

		expect((await runTriggers([open("start")])).fired).toEqual(["start"]);
		expect((await runtimeItem.getValue()).lastStarted).toBeNull();
	});

	it("keeps what to restore when the restore request is lost", async () => {
		const server = fakeServer({ flow: flow({ TimeBucketId: 3, StartTime: 1234 }) });
		await accountItem.setValue({ server: SERVER, apiKey: "key", keyId: 1, clientName: "Test", connectedAt: 0 });
		await keepLocally({ id: "back", definition: definition({ event: "close", actions: [{ type: "restoreTimer" }] }) });
		const lastStarted = { triggerId: "x", startedStartTime: 1234, previous: null, at: 0 };
		await runtimeItem.setValue({ lastFired: {}, snoozes: [], lastStarted });
		const answer = server.fetchMock.getMockImplementation()!;
		server.fetchMock.mockImplementation(async (input, init) => {
			if (new URL(String(input)).pathname === "/api/flow/stop") throw new TypeError("Failed to fetch");
			return answer(input, init);
		});
		const close = { triggerId: "back", event: "close" as const, tabId: 1, url: "https://youtube.com/" };

		expect((await runTriggers([close])).errors).toHaveLength(1);
		expect((await runtimeItem.getValue()).lastStarted).toEqual(lastStarted);

		server.fetchMock.mockImplementation(answer);
		await runtimeItem.setValue({ ...(await runtimeItem.getValue()), lastFired: {} });
		await runTriggers([close]);
		expect(server.state.flow.IsRunning).toBe(false);
		expect((await runtimeItem.getValue()).lastStarted).toBeNull();
	});

	it("leaves a timer alone once it was changed by hand", async () => {
		const server = fakeServer();
		await accountItem.setValue({ server: SERVER, apiKey: "key", keyId: 1, clientName: "Test", connectedAt: 0 });
		await keepLocally({ id: "back", definition: definition({ event: "close", actions: [{ type: "restoreTimer" }] }) });
		await runtimeItem.setValue({ lastFired: {}, snoozes: [], lastStarted: { triggerId: "x", startedStartTime: 1, previous: null, at: 0 } });
		server.state.flow = flow({ StartTime: 2 });

		const report = await runTriggers([{ triggerId: "back", event: "close", tabId: 1, url: "https://youtube.com/" }]);

		expect(report.skipped).toEqual(["back: restoreTimer"]);
		expect(server.calls.some((call) => call.method === "POST")).toBe(false);
	});

	it("keeps a running timer when told to, and never restarts the same bucket", async () => {
		const server = fakeServer({ flow: flow({ TimeBucketId: 3 }) });
		await accountItem.setValue({ server: SERVER, apiKey: "key", keyId: 1, clientName: "Test", connectedAt: 0 });
		await keepLocally({ id: "same", definition: definition() });

		expect((await runTriggers([open("same")])).skipped).toEqual(["same: startTimer"]);

		server.state.flow = flow({ TimeBucketId: 9 });
		await keepLocally({ id: "keep", definition: definition({ actions: [{ type: "startTimer", bucketId: 3, whenRunning: "keep" }] }) });
		expect((await runTriggers([open("keep")])).skipped).toEqual(["keep: startTimer"]);
		expect(server.calls.some((call) => call.method === "POST")).toBe(false);
	});

	it("stops only the buckets it names", async () => {
		const server = fakeServer({ flow: flow({ TimeBucketId: 9 }) });
		await accountItem.setValue({ server: SERVER, apiKey: "key", keyId: 1, clientName: "Test", connectedAt: 0 });
		await keepLocally({ id: "stop", definition: definition({ event: "leave", actions: [{ type: "stopTimer", bucketIds: [3] }] }) });
		const leave = { triggerId: "stop", event: "leave" as const, tabId: 1, url: "https://youtube.com/" };

		expect((await runTriggers([leave])).skipped).toEqual(["stop: stopTimer"]);

		server.state.flow = flow({ TimeBucketId: 3, StartTime: 1234 });
		await runtimeItem.setValue({ lastFired: {}, snoozes: [], lastStarted: null });
		await runTriggers([leave]);
		expect(server.calls.find((call) => call.path === "/api/flow/stop")?.body).toEqual({ expectedStartTime: 1234 });
	});

	it("logs what fired, what failed and what was held back, newest first", async () => {
		await keepLocally(
			{ id: "away", definition: definition({ actions: [{ type: "redirect", url: "https://timehex.net/" }] }) },
			{
				id: "goals",
				definition: definition({
					conditions: { type: "group", match: "all", conditions: [{ type: "dayCompletion", compare: "under", percent: 100 }] },
					actions: [{ type: "closeTab" }],
				}),
			},
		);
		await runTriggers([open("away", 11), open("goals", 12)]);

		await keepLocally({ id: "broken", definition: definition({ actions: [{ type: "redirect", url: "https://timehex.net/" }] }) });
		vi.mocked(fakeBrowser.tabs.update).mockRejectedValueOnce(new Error("No tab with id 13."));
		await runTriggers([open("broken", 13)]);

		expect((await activityItem.getValue()).map(({ trigger, host, outcome, detail }) => ({ trigger, host, outcome, detail }))).toEqual([
			{ trigger: "broken", host: "www.youtube.com", outcome: "failed", detail: expect.stringContaining("No tab with id 13.") },
			{ trigger: "away", host: "www.youtube.com", outcome: "fired", detail: null },
			{ trigger: "goals", host: "www.youtube.com", outcome: "unknown", detail: "Not signed in to TimeHex." },
		]);
	});

	it("stops two triggers bouncing a tab between them", async () => {
		await keepLocally({ id: "bounce", definition: definition({ actions: [{ type: "redirect", url: "https://example.org" }] }) });
		for (let attempt = 0; attempt < 5; attempt++) await runTriggers([open("bounce", 42)]);
		expect(vi.mocked(fakeBrowser.tabs.update).mock.calls.filter(([tabId]) => tabId === 42)).toHaveLength(3);
	});
});
