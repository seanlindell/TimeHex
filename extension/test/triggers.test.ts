import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	deleteTrigger,
	exportTriggers,
	listTriggers,
	moveTrigger,
	parseTriggerImport,
	saveTrigger,
	setPausedHere,
	syncTriggers,
	TriggerSaveError,
} from "../lib/triggers";
import { accountItem, localTriggersItem, syncedTriggersItem } from "../lib/storage";
import { definition } from "./helpers";
import { fakeServer } from "./fakeServer";

const SERVER = "https://timehex.example.com";

async function signIn(apiKey = "key-1") {
	await accountItem.setValue({ server: SERVER, apiKey, keyId: 5, clientName: "Test", connectedAt: 0 });
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("triggers kept in this browser", () => {
	beforeEach(() => {
		fakeServer();
	});

	it("saves, lists, reorders and deletes without an account or the network", async () => {
		const first = await saveTrigger({ name: "First", enabled: true, scope: "local", definition: definition() }, null);
		const second = await saveTrigger({ name: "Second", enabled: true, scope: "local", definition: definition() }, null);

		const lists = await listTriggers();
		let local = lists.local;
		expect(local.map((item) => item.name)).toEqual(["First", "Second"]);
		expect(lists.synced).toEqual([]);

		await moveTrigger(local[1]!, -1);
		({ local } = await listTriggers());
		expect(local.map((item) => item.id)).toEqual([second, first]);

		await saveTrigger({ name: "  Renamed ", enabled: false, scope: "local", definition: definition() }, local[0]!);
		({ local } = await listTriggers());
		expect(local[0]).toMatchObject({ id: second, name: "Renamed", enabled: false });

		await deleteTrigger(local[0]!);
		expect((await listTriggers()).local.map((item) => item.id)).toEqual([first]);
	});

	it("refuses an invalid rule with the rules' own message", async () => {
		await expect(saveTrigger({ name: "Bad", enabled: true, scope: "local", definition: { ...definition(), actions: [] } }, null))
			.rejects.toThrow("Add at least one action.");
	});

	it("needs an account to keep a trigger in it", async () => {
		await expect(saveTrigger({ name: "Synced", enabled: true, scope: "synced", definition: definition() }, null))
			.rejects.toBeInstanceOf(TriggerSaveError);
	});
});

describe("triggers kept in the account", () => {
	it("creates on the server with the browser's id, and keeps a copy for offline use", async () => {
		const server = fakeServer();
		await signIn();

		const id = await saveTrigger({ name: "Synced", enabled: true, scope: "synced", definition: definition() }, null);

		const create = server.calls.find((call) => call.path === "/api/trigger/create")!;
		expect(create).toMatchObject({ method: "POST", authorization: "key-1", body: { id, name: "Synced", enabled: true } });
		expect((await syncedTriggersItem.getValue())?.triggers.map((trigger) => trigger.Id)).toEqual([id]);
		expect((await listTriggers()).synced[0]).toMatchObject({ id, scope: "synced", pausedHere: false });
	});

	it("keeps a save's answer out of the copy of an account signed in meanwhile", async () => {
		const server = fakeServer();
		await signIn("key-1");
		const answer = server.fetchMock.getMockImplementation()!;
		server.fetchMock.mockImplementationOnce(async (input, init) => {
			const response = await answer(input, init);
			await signIn("key-2");
			return response;
		});

		await saveTrigger({ name: "Old account's", enabled: true, scope: "synced", definition: definition() }, null);

		expect(await syncedTriggersItem.getValue()).toBeNull();
	});

	it("keeps a delete made while a sync was on its way", async () => {
		const server = fakeServer();
		await signIn();
		const id = await saveTrigger({ name: "Doomed", enabled: true, scope: "synced", definition: definition() }, null);
		const answer = server.fetchMock.getMockImplementation()!;
		let release!: () => void;
		const held = new Promise<void>((resolve) => (release = resolve));
		server.fetchMock.mockImplementationOnce(async (input, init) => {
			const response = await answer(input, init);
			await held;
			return response;
		});

		const sync = syncTriggers();
		await vi.waitFor(() => expect(server.calls.at(-1)?.path).toBe("/api/trigger/all"));
		await new Promise((resolve) => setTimeout(resolve, 2));
		await deleteTrigger((await listTriggers()).synced[0]!);
		release();

		expect(await sync).toBe(false);
		expect((await listTriggers()).synced.map((trigger) => trigger.id)).not.toContain(id);
	});

	it("edits against the version it loaded, and shows the other version on a conflict", async () => {
		const server = fakeServer();
		await signIn();
		await saveTrigger({ name: "Synced", enabled: true, scope: "synced", definition: definition() }, null);
		const [item] = (await listTriggers()).synced;

		server.state.refuseNextEdit = "conflict";
		await expect(saveTrigger({ name: "Mine", enabled: true, scope: "synced", definition: definition() }, item!)).rejects.toThrow("another browser");
		expect(server.calls.at(-1)?.body).toMatchObject({ expectedUpdatedAt: 1 });
		expect((await listTriggers()).synced[0]!.name).toBe("Changed elsewhere");
	});

	it("moves a trigger between the account and the browser under the same id", async () => {
		fakeServer();
		await signIn();
		const id = await saveTrigger({ name: "Local", enabled: true, scope: "local", definition: definition() }, null);

		await saveTrigger({ name: "Local", enabled: true, scope: "synced", definition: definition() }, (await listTriggers()).local[0]!);
		let lists = await listTriggers();
		expect(lists.local).toEqual([]);
		expect(lists.synced.map((item) => item.id)).toEqual([id]);

		await saveTrigger({ name: "Local", enabled: true, scope: "local", definition: definition() }, lists.synced[0]!);
		lists = await listTriggers();
		expect(lists.synced).toEqual([]);
		expect(lists.local.map((item) => item.id)).toEqual([id]);
	});

	it("pauses a synced trigger in this browser only", async () => {
		fakeServer();
		await signIn();
		const id = await saveTrigger({ name: "Synced", enabled: true, scope: "synced", definition: definition() }, null);

		await setPausedHere(id, true);

		expect((await listTriggers()).synced[0]).toMatchObject({ id, enabled: true, pausedHere: true });
	});

	it("ignores a copy that came from another server", async () => {
		fakeServer();
		await signIn();
		await syncedTriggersItem.setValue({ server: "https://other.example", triggers: [{ Id: "x", Name: "x", Enabled: true, Position: 0, Definition: definition(), CreatedAt: 0, UpdatedAt: 0 }], fetchedAt: 0 });
		expect((await listTriggers()).synced).toEqual([]);
	});

	it("signs the browser out when the server no longer accepts its key, keeping local triggers", async () => {
		fakeServer();
		await signIn("revoked");
		await localTriggersItem.setValue([{ Id: "l", Name: "l", Enabled: true, Position: 0, Definition: definition(), CreatedAt: 0, UpdatedAt: 0 }]);

		expect(await syncTriggers()).toBe(false);

		expect(await accountItem.getValue()).toBeNull();
		expect((await localTriggersItem.getValue()).length).toBe(1);
	});
});

describe("import and export", () => {
	it("round-trips", () => {
		const text = exportTriggers([{ id: "a", name: "A", enabled: false, position: 0, scope: "local", definition: definition(), updatedAt: 0, pausedHere: false }]);
		expect(parseTriggerImport(text)).toEqual([{ name: "A", enabled: false, definition: definition() }]);
	});

	it.each([
		["not JSON", "{"],
		["another file", JSON.stringify({ hello: "world" })],
		["a bad trigger", JSON.stringify({ format: "timehex-triggers", version: 1, triggers: [{ name: "A", definition: { version: 1 } }] })],
	])("refuses %s", (_, text) => {
		expect(() => parseTriggerImport(text)).toThrow(TriggerSaveError);
	});
});
