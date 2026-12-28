import { describe, expect, it } from "vitest";
import { candidatesFor, planActions, runnableTriggers, type RunnableTrigger } from "../lib/engine/plan";
import type { TrackerEvent } from "../lib/engine/tracker";
import type { RuntimeState } from "../lib/storage";
import { definition } from "./helpers";

const NOW = 1_800_000_000_000;
const emptyRuntime: RuntimeState = { lastFired: {}, snoozes: [], lastStarted: null };

function trigger(id: string, overrides: Record<string, unknown> = {}): RunnableTrigger {
	return { id, name: id, scope: "local", definition: definition(overrides) };
}

const openYoutube = (triggerId: string, tabId = 1): TrackerEvent => ({ triggerId, event: "open", tabId, url: "https://www.youtube.com/" });

describe("runnableTriggers", () => {
	const view = (id: string, position: number, enabled = true) => ({
		Id: id,
		Name: id,
		Enabled: enabled,
		Position: position,
		Definition: definition(),
		CreatedAt: 0,
		UpdatedAt: 0,
	});

	it("runs synced triggers first, each list in order, leaving out disabled, paused and unreadable ones", () => {
		const unreadable = { ...view("future", 0), Definition: { ...definition(), version: 2 } as never };
		const result = runnableTriggers(
			[view("s2", 2), view("s1", 1), view("off", 0, false), view("paused", 3), unreadable],
			[view("l2", 5), view("l1", 0)],
			["paused"],
		);
		expect(result.map((item) => `${item.scope}:${item.id}`)).toEqual(["synced:s1", "synced:s2", "local:l1", "local:l2"]);
	});
});

describe("candidatesFor", () => {
	it("keeps triggers listening for the event, out of cooldown and not snoozed", () => {
		const triggers = [
			trigger("plain"),
			trigger("leaving", { event: "leave", actions: [{ type: "stopTimer" }] }),
			trigger("cooling", { cooldownMinutes: 10 }),
			trigger("cooled", { cooldownMinutes: 10 }),
			trigger("snoozed"),
		];
		const runtime: RuntimeState = {
			...emptyRuntime,
			lastFired: { cooling: NOW - 9 * 60_000, cooled: NOW - 10 * 60_000, plain: NOW - 1000 },
			snoozes: [{ triggerId: "snoozed", host: "www.youtube.com", until: NOW + 1000 }],
		};
		const events = triggers.map((item) => openYoutube(item.id));

		const result = candidatesFor(events, triggers, runtime, NOW);

		expect(result.map((candidate) => candidate.trigger.id)).toEqual(["plain", "cooled"]);
	});

	it("lets a snooze lapse and applies it to its own site only", () => {
		const triggers = [trigger("a"), trigger("b")];
		const runtime: RuntimeState = {
			...emptyRuntime,
			snoozes: [
				{ triggerId: "a", host: "www.youtube.com", until: NOW },
				{ triggerId: "b", host: "m.youtube.com", until: NOW + 60_000 },
			],
		};
		expect(candidatesFor([openYoutube("a"), openYoutube("b")], triggers, runtime, NOW).map((c) => c.trigger.id)).toEqual(["a", "b"]);
	});
});

describe("planActions", () => {
	it("keeps the first timer change and the first change to each tab, timer first", () => {
		const first = trigger("first", { actions: [{ type: "redirect", url: "https://timehex.net" }, { type: "startTimer", bucketId: 1 }] });
		const second = trigger("second", { actions: [{ type: "stopTimer" }, { type: "closeTab" }, { type: "notify", message: "hi" }] });
		const otherTab = trigger("other", { actions: [{ type: "closeTab" }] });

		const plan = planActions([
			{ trigger: first, event: openYoutube("first", 1) },
			{ trigger: second, event: openYoutube("second", 1) },
			{ trigger: otherTab, event: openYoutube("other", 2) },
		]);

		expect(plan.map((step) => `${step.trigger.id}:${step.action.type}@${step.tabId}`)).toEqual([
			"first:startTimer@1",
			"second:notify@1",
			"first:redirect@1",
			"other:closeTab@2",
		]);
	});

	it("adds a tag after the timer it belongs to starts", () => {
		const item = trigger("t", { actions: [{ type: "addTag", tagId: 4 }, { type: "startTimer", bucketId: 1 }] });
		expect(planActions([{ trigger: item, event: openYoutube("t") }]).map((step) => step.action.type)).toEqual(["startTimer", "addTag"]);
	});
});
