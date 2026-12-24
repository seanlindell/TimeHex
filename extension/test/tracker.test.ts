import { describe, expect, it } from "vitest";
import { emptyTrackerState, observe, seedTrackerState, type Observation, type TrackedTrigger, type TrackerState } from "../lib/engine/tracker";

const youtube: TrackedTrigger = { id: "yt", match: { include: [{ kind: "domain", value: "youtube.com" }], exclude: [] } };
const github: TrackedTrigger = { id: "gh", match: { include: [{ kind: "domain", value: "github.com" }], exclude: [] } };
const triggers = [youtube, github];

/** Runs observations in order, returning every event as "trigger:event@tab". */
function run(observations: Observation[], start: TrackerState = emptyTrackerState()) {
	let state = start;
	const events: string[] = [];
	for (const observation of observations) {
		const result = observe(state, observation, triggers);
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
		// Only the switch to the tab counts.
		expect(events).toEqual(["yt:focus@1"]);
	});

	it("leaves before it opens when a tab moves from one site to another", () => {
		const { events } = run([
			{ kind: "focus", tabId: 1, url: "https://youtube.com/" },
			{ kind: "navigate", tabId: 1, url: "https://github.com/" },
		]);
		expect(events).toEqual(["yt:focus@1", "yt:leave@1", "yt:close@1", "gh:open@1", "gh:focus@1"]);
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

	it("ignores the browser's own pages", () => {
		const { events } = run([{ kind: "navigate", tabId: 1, url: "chrome://newtab/" }, { kind: "navigate", tabId: 1, url: null }]);
		expect(events).toEqual([]);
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
