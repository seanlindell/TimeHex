import { describe, expect, it } from "vitest";
import {
	emptyTrackerState,
	observe,
	REPLACEMENT_WINDOW_MS,
	seedTrackerState,
	vanishedTabs,
	type Observation,
	type TrackedTrigger,
	type TrackerState,
} from "../lib/engine/tracker";

const youtube: TrackedTrigger = { id: "yt", match: { include: [{ kind: "domain", value: "youtube.com" }], exclude: [] } };
const github: TrackedTrigger = { id: "gh", match: { include: [{ kind: "domain", value: "github.com" }], exclude: [] } };
const triggers = [youtube, github];

/**
 * Runs observations in order, returning every event as "trigger:event@tab".
 * Each is reported 100 ms after the one before, unless it says when (`at`).
 */
function run(observations: (Observation & { at?: number })[], start: TrackerState = emptyTrackerState()) {
	let state = start;
	const events: string[] = [];
	for (const [index, observation] of observations.entries()) {
		const result = observe(state, observation, triggers, observation.at ?? index * 100);
		state = result.state;
		events.push(...result.events.map((event) => `${event.triggerId}:${event.event}@${event.tabId}`));
	}
	return { state, events };
}

describe("observe", () => {
	it("opens and focuses a site in the tab in front", () => {
		const { events } = run([
			{ kind: "focus", tabId: 1, url: "https://example.com/" },
			{ kind: "navigate", tabId: 1, url: "https://www.youtube.com/watch?v=1" },
		]);
		expect(events).toEqual(["yt:open@1", "yt:focus@1"]);
	});

	it("opens a site in a background tab without focusing it", () => {
		const { events } = run([
			{ kind: "focus", tabId: 1, url: "https://example.com/" },
			{ kind: "navigate", tabId: 2, url: "https://youtube.com/" },
		]);
		expect(events).toEqual(["yt:open@2"]);
	});

	it("does not reopen a site on a reload or a move within it", () => {
		const { events } = run([
			{ kind: "focus", tabId: 1, url: "https://youtube.com/" },
			{ kind: "navigate", tabId: 1, url: "https://youtube.com/" },
			{ kind: "navigate", tabId: 1, url: "https://youtube.com/watch?v=2" },
		]);
		// Only the first sight of the tab counts.
		expect(events).toEqual(["yt:open@1", "yt:focus@1"]);
	});

	it("leaves before it opens when a tab moves from one site to another", () => {
		const { events } = run([
			{ kind: "focus", tabId: 1, url: "https://youtube.com/" },
			{ kind: "navigate", tabId: 1, url: "https://github.com/" },
		]);
		expect(events).toEqual(["yt:open@1", "yt:focus@1", "yt:leave@1", "yt:close@1", "gh:open@1", "gh:focus@1"]);
	});

	it("closes a site only when no other tab still shows it", () => {
		const { events } = run([
			{ kind: "navigate", tabId: 1, url: "https://youtube.com/a" },
			{ kind: "navigate", tabId: 2, url: "https://youtube.com/b" },
			{ kind: "focus", tabId: 1 },
			{ kind: "close", tabId: 1 },
			{ kind: "close", tabId: 2 },
		]);
		expect(events).toEqual(["yt:open@1", "yt:open@2", "yt:focus@1", "yt:leave@1", "yt:close@2"]);
	});

	it("focuses and leaves as you switch tabs, but not between two tabs on one site", () => {
		const { events } = run([
			{ kind: "navigate", tabId: 1, url: "https://youtube.com/a" },
			{ kind: "navigate", tabId: 2, url: "https://youtube.com/b" },
			{ kind: "navigate", tabId: 3, url: "https://example.com/" },
			{ kind: "focus", tabId: 1 },
			{ kind: "focus", tabId: 2 },
			{ kind: "focus", tabId: 3 },
		]);
		expect(events).toEqual(["yt:open@1", "yt:open@2", "yt:focus@1", "yt:leave@2"]);
	});

	it("forgets a closed tab that was never tracked without events", () => {
		const { events, state } = run([{ kind: "close", tabId: 9 }]);
		expect(events).toEqual([]);
		expect(state).toEqual(emptyTrackerState());
	});

	it("passes on where a tab came from", () => {
		const first = observe(emptyTrackerState(), { kind: "navigate", tabId: 1, url: "https://example.com/" }, triggers).state;
		const { events } = observe(first, { kind: "navigate", tabId: 1, url: "https://youtube.com/" }, triggers);
		expect(events[0]).toMatchObject({ event: "open", url: "https://youtube.com/", from: "https://example.com/" });
	});

	it("opens a site in a tab first heard of when it comes to the front", () => {
		const { events } = run([
			{ kind: "focus", tabId: 1, url: "https://example.com/" },
			{ kind: "focus", tabId: 2, url: "https://youtube.com/" },
			{ kind: "navigate", tabId: 2, url: "https://youtube.com/" },
		]);
		expect(events).toEqual(["yt:open@2", "yt:focus@2"]);
	});

	it("reads iOS Safari's replaced tab as the same tab moving to a new page", () => {
		// Typing an address: the old tab closes, a new one comes to the front
		// already on the page, then reports that page.
		const { events, state } = run([
			{ kind: "focus", tabId: 1, url: "https://github.com/" },
			{ kind: "close", tabId: 1 },
			{ kind: "focus", tabId: 2, url: "https://youtube.com/" },
			{ kind: "navigate", tabId: 2, url: "https://youtube.com/" },
		]);
		expect(events).toEqual(["gh:open@1", "gh:focus@1", "gh:leave@2", "gh:close@2", "yt:open@2", "yt:focus@2"]);
		expect(state).toEqual({ tabs: { 2: "https://youtube.com/" }, focusedTabId: 2 });
	});

	it("passes on where a replaced tab came from, and stays on a site moved within", () => {
		let state = observe(emptyTrackerState(), { kind: "focus", tabId: 1, url: "https://example.com/" }, triggers, 0).state;
		state = observe(state, { kind: "close", tabId: 1 }, triggers, 0).state;
		const opened = observe(state, { kind: "focus", tabId: 2, url: "https://youtube.com/a" }, triggers, 300);
		expect(opened.events[0]).toMatchObject({ event: "open", tabId: 2, from: "https://example.com/" });

		state = observe(opened.state, { kind: "close", tabId: 2 }, triggers, 1000).state;
		const moved = observe(state, { kind: "focus", tabId: 3, url: "https://youtube.com/b" }, triggers, 1200);
		expect(moved.events).toEqual([]);
	});

	it("closes the tab in front once nothing replaces it", () => {
		const held = run([
			{ kind: "focus", tabId: 1, url: "https://youtube.com/" },
			{ kind: "close", tabId: 1 },
		]);
		expect(held.events).toEqual(["yt:open@1", "yt:focus@1"]);

		const settled = observe(held.state, { kind: "settle", tabId: 1 }, triggers, 1100);
		expect(settled.events.map((event) => event.event)).toEqual(["leave", "close"]);
		expect(settled.state).toEqual({ tabs: {}, focusedTabId: null });
	});

	it("closes the tab in front before whatever comes next", () => {
		const { events } = run([
			{ kind: "navigate", tabId: 2, url: "https://github.com/" },
			{ kind: "focus", tabId: 1, url: "https://youtube.com/" },
			{ kind: "close", tabId: 1 },
			{ kind: "close", tabId: 1 },
			{ kind: "focus", tabId: 2 },
			{ kind: "settle", tabId: 1 },
		]);
		expect(events).toEqual(["gh:open@2", "yt:open@1", "yt:focus@1", "yt:leave@1", "yt:close@1", "gh:focus@2"]);
	});

	it("reads closing one of two tabs on a site, and landing on the other, as staying on it", () => {
		const { state, events } = run([
			{ kind: "navigate", tabId: 2, url: "https://youtube.com/b" },
			{ kind: "focus", tabId: 1, url: "https://youtube.com/a" },
			{ kind: "close", tabId: 1 },
			{ kind: "focus", tabId: 2 },
			{ kind: "settle", tabId: 1 },
		]);
		expect(events).toEqual(["yt:open@2", "yt:open@1", "yt:focus@1"]);
		expect(state).toEqual({ tabs: { 2: "https://youtube.com/b" }, focusedTabId: 2 });
	});

	it("does not take a tab that comes to the front late for a replacement", () => {
		const { events } = run([
			{ kind: "focus", tabId: 1, url: "https://youtube.com/", at: 0 },
			{ kind: "close", tabId: 1, at: 0 },
			{ kind: "focus", tabId: 2, url: "https://youtube.com/", at: REPLACEMENT_WINDOW_MS + 1 },
		]);
		expect(events).toEqual(["yt:open@1", "yt:focus@1", "yt:leave@1", "yt:close@1", "yt:open@2", "yt:focus@2"]);
	});

	it("moves a prerendered tab's address and focus to the tab that replaced it", () => {
		const { events, state } = run([
			{ kind: "focus", tabId: 1, url: "https://example.com/" },
			{ kind: "replace", removedTabId: 1, addedTabId: 5, url: "https://youtube.com/" },
			{ kind: "replace", removedTabId: 5, addedTabId: 6 },
		]);
		expect(events).toEqual(["yt:open@5", "yt:focus@5"]);
		expect(state).toEqual({ tabs: { 6: "https://youtube.com/" }, focusedTabId: 6 });
	});

	it("ignores the browser's own pages", () => {
		const { events } = run([{ kind: "navigate", tabId: 1, url: "chrome://newtab/" }, { kind: "navigate", tabId: 1, url: null }]);
		expect(events).toEqual([]);
	});
});

describe("vanishedTabs", () => {
	it("closes the tabs that are gone, the one in front last", () => {
		const state: TrackerState = { tabs: { 1: "https://youtube.com/", 2: null, 3: "https://github.com/" }, focusedTabId: 1 };
		expect(vanishedTabs(state, [3, 4])).toEqual([{ kind: "close", tabId: 2 }, { kind: "close", tabId: 1 }]);
	});

	it("leaves a held close to its timer", () => {
		const state: TrackerState = { tabs: { 1: "https://youtube.com/" }, focusedTabId: 1, heldClose: { tabId: 1, at: 0 } };
		expect(vanishedTabs(state, [])).toEqual([]);
	});

	it("lets a stale tab no longer keep a site open", () => {
		const stale: TrackerState = { tabs: { 7: "https://youtube.com/", 8: "https://youtube.com/" }, focusedTabId: 8 };
		const { events } = run([...vanishedTabs(stale, [8]), { kind: "close", tabId: 8 }, { kind: "settle", tabId: 8 }], stale);
		expect(events).toEqual(["yt:leave@8", "yt:close@8"]);
	});
});

describe("seedTrackerState", () => {
	it("records what is open, and the active tab of the focused window, firing nothing", () => {
		const state = seedTrackerState([
			{ id: 1, url: "https://youtube.com/", active: true, windowFocused: false },
			{ id: 2, url: "https://github.com/", active: true, windowFocused: true },
			{ id: 3 },
		]);
		expect(state).toEqual({ tabs: { 1: "https://youtube.com/", 2: "https://github.com/", 3: null }, focusedTabId: 2 });
	});
});
