import { matchesTriggerUrl } from "../../../shared/triggers/match";
import type { TriggerEvent, TriggerUrlMatch } from "../../../shared/triggers/definition";

/**
 * Turns what the browser reports about tabs into trigger events. It is pure:
 * the background keeps `TrackerState` in session storage (a Manifest V3
 * background can be stopped between events) and feeds each report through
 * `observe`.
 *
 * The events, per trigger (see `TRIGGER_EVENTS`):
 * - `open`: a tab moves to a matching page from one that did not match, or a
 *   tab first heard of when it comes to the front is already on one.
 * - `focus`: the page in front of you becomes a matching one.
 * - `leave`: the page in front of you stops being a matching one.
 * - `close`: no open tab shows a matching page any more.
 *
 * "In front of you" is the active tab of the browser window last focused.
 * Switching to another application is not leaving: the browser cannot tell
 * whether its window is still on screen.
 */

export type TrackedTrigger = { id: string; match: TriggerUrlMatch };

/**
 * How long the close of the tab in front is held back, in case it was a
 * replacement. iOS Safari loads an address typed into the address bar in a
 * new tab that takes the old one's place: it reports the old tab closed, then
 * activates a tab it has never mentioned, already showing the new page. Held
 * this long, the pair reads as one tab moving to a new page, so a trigger sees
 * `open` (and no `leave` and `close` when both pages match it).
 */
export const REPLACEMENT_WINDOW_MS = 1000;

export type TrackerState = {
	/** Each open tab's address, null for a page no trigger can match (a new tab, the browser's own pages). */
	tabs: Record<string, string | null>;
	focusedTabId: number | null;
	/** The tab in front, reported closed and not yet treated as closed (see `REPLACEMENT_WINDOW_MS`). */
	heldClose?: { tabId: number; at: number } | null;
};

export type Observation =
	/** A tab's address changed (a navigation, or a page changing its own address). */
	| { kind: "navigate"; tabId: number; url: string | null }
	/** A different tab is now in front: activated in the focused window, or its window was focused. */
	| { kind: "focus"; tabId: number; url?: string | null }
	| { kind: "close"; tabId: number }
	/** One tab took another's place (a prerendered page swapped in): it inherits the other's address and focus, then moves to `url` when given. */
	| { kind: "replace"; removedTabId: number; addedTabId: number; url?: string | null }
	/** The window for a held close has passed. */
	| { kind: "settle"; tabId: number };

export type TrackerEvent = {
	triggerId: string;
	event: TriggerEvent;
	tabId: number;
	url: string;
	/** For `open` and `focus` after a navigation: the address the tab came from, if it had one. */
	from?: string | null;
};

export function emptyTrackerState(): TrackerState {
	return { tabs: {}, focusedTabId: null };
}

function matches(trigger: TrackedTrigger, url: string | null | undefined): boolean {
	return url != null && matchesTriggerUrl(trigger.match, url);
}

function anotherTabMatches(state: TrackerState, trigger: TrackedTrigger, exceptTabId: number): boolean {
	return Object.entries(state.tabs).some(([tabId, url]) => Number(tabId) !== exceptTabId && matches(trigger, url));
}

function withoutHold(state: TrackerState): TrackerState {
	return { tabs: state.tabs, focusedTabId: state.focusedTabId };
}

/** `now` is when the browser reported the observation; it only decides how long a close is held. */
export function observe(
	state: TrackerState,
	observation: Observation,
	triggers: readonly TrackedTrigger[],
	now: number = Date.now(),
): { state: TrackerState; events: TrackerEvent[] } {
	const held = state.heldClose ?? null;
	if (held == null) {
		if (observation.kind === "settle") return { state, events: [] };
		if (observation.kind === "close" && observation.tabId === state.focusedTabId && String(observation.tabId) in state.tabs) {
			return { state: { ...state, heldClose: { tabId: observation.tabId, at: now } }, events: [] };
		}
		return apply(state, observation, triggers);
	}

	// The held tab reported closed again, or the timer of a close already applied.
	if (observation.kind === "close" && observation.tabId === held.tabId) return { state, events: [] };
	if (observation.kind === "settle" && observation.tabId !== held.tabId) return { state, events: [] };

	const rest = withoutHold(state);
	if (observation.kind === "replace" && observation.removedTabId === held.tabId) return apply(rest, observation, triggers);
	if (observation.kind === "focus" && observation.tabId !== held.tabId && now - held.at <= REPLACEMENT_WINDOW_MS) {
		if (!(String(observation.tabId) in state.tabs)) {
			return apply(rest, { kind: "replace", removedTabId: held.tabId, addedTabId: observation.tabId, url: observation.url }, triggers);
		}
		// The browser brought a tab it already had forward because the one in
		// front closed: a switch to that tab, then the close of one no longer in
		// front. Closing one of two tabs on a site leaves nothing.
		const switched = apply(rest, observation, triggers);
		const closed = apply(switched.state, { kind: "close", tabId: held.tabId }, triggers);
		const events = [...switched.events, ...closed.events];
		const departing = (event: TrackerEvent) => event.event === "leave" || event.event === "close";
		return { state: closed.state, events: [...events.filter(departing), ...events.filter((event) => !departing(event))] };
	}

	const closed = apply(rest, { kind: "close", tabId: held.tabId }, triggers);
	if (observation.kind === "settle") return closed;
	const next = observe(closed.state, observation, triggers, now);
	return { state: next.state, events: [...closed.events, ...next.events] };
}

function apply(
	state: TrackerState,
	observation: Exclude<Observation, { kind: "settle" }>,
	triggers: readonly TrackedTrigger[],
): { state: TrackerState; events: TrackerEvent[] } {
	const departures: TrackerEvent[] = [];
	const arrivals: TrackerEvent[] = [];

	switch (observation.kind) {
		case "navigate": {
			const key = String(observation.tabId);
			const previous = state.tabs[key] ?? null;
			const next = observation.url;
			if (previous === next && key in state.tabs) return { state, events: [] };
			const focused = state.focusedTabId === observation.tabId;
			const tabs = { ...state.tabs, [key]: next };

			for (const trigger of triggers) {
				const before = matches(trigger, previous);
				const after = matches(trigger, next);
				if (before && !after) {
					if (focused) departures.push({ triggerId: trigger.id, event: "leave", tabId: observation.tabId, url: previous! });
					if (!anotherTabMatches(state, trigger, observation.tabId)) {
						departures.push({ triggerId: trigger.id, event: "close", tabId: observation.tabId, url: previous! });
					}
				} else if (!before && after) {
					arrivals.push({ triggerId: trigger.id, event: "open", tabId: observation.tabId, url: next!, from: previous });
					if (focused) arrivals.push({ triggerId: trigger.id, event: "focus", tabId: observation.tabId, url: next!, from: previous });
				}
			}
			return { state: { ...state, tabs }, events: [...departures, ...arrivals] };
		}

		case "focus": {
			const key = String(observation.tabId);
			// A tab first heard of when it comes to the front, already showing
			// a page, opened that page as far as any trigger can tell.
			const unseen = !(key in state.tabs);
			const tabs = observation.url === undefined ? state.tabs : { ...state.tabs, [key]: observation.url };
			const previousId = state.focusedTabId;
			const previous = previousId == null || previousId === observation.tabId ? null : tabs[String(previousId)] ?? null;
			const next = tabs[key] ?? null;

			for (const trigger of triggers) {
				const before = matches(trigger, previous);
				const after = matches(trigger, next);
				if (unseen && after) arrivals.push({ triggerId: trigger.id, event: "open", tabId: observation.tabId, url: next!, from: null });
				if (previousId === observation.tabId) continue;
				if (before && !after) departures.push({ triggerId: trigger.id, event: "leave", tabId: previousId!, url: previous! });
				else if (!before && after) arrivals.push({ triggerId: trigger.id, event: "focus", tabId: observation.tabId, url: next! });
			}
			return { state: { ...state, tabs, focusedTabId: observation.tabId }, events: [...departures, ...arrivals] };
		}

		case "close": {
			const key = String(observation.tabId);
			if (!(key in state.tabs)) {
				return { state: state.focusedTabId === observation.tabId ? { ...state, focusedTabId: null } : state, events: [] };
			}
			const previous = state.tabs[key] ?? null;
			const focused = state.focusedTabId === observation.tabId;
			const tabs = Object.fromEntries(Object.entries(state.tabs).filter(([tabId]) => tabId !== key));

			for (const trigger of triggers) {
				if (!matches(trigger, previous)) continue;
				if (focused) departures.push({ triggerId: trigger.id, event: "leave", tabId: observation.tabId, url: previous! });
				if (!anotherTabMatches(state, trigger, observation.tabId)) {
					departures.push({ triggerId: trigger.id, event: "close", tabId: observation.tabId, url: previous! });
				}
			}
			return { state: { ...state, tabs, focusedTabId: focused ? null : state.focusedTabId }, events: departures };
		}

		case "replace": {
			const removed = String(observation.removedTabId);
			const tabs = Object.fromEntries(Object.entries(state.tabs).filter(([tabId]) => tabId !== removed));
			if (removed in state.tabs) tabs[String(observation.addedTabId)] = state.tabs[removed] ?? null;
			const renamed: TrackerState = {
				...state,
				tabs,
				focusedTabId: state.focusedTabId === observation.removedTabId ? observation.addedTabId : state.focusedTabId,
			};
			if (observation.url === undefined) return { state: renamed, events: [] };
			return apply(renamed, { kind: "navigate", tabId: observation.addedTabId, url: observation.url }, triggers);
		}
	}
}

/**
 * Closes for the tabs the state remembers that the browser no longer has: the
 * background missed their close (it was not running, or the browser kept the
 * state past the tabs). The tab in front comes last, so its close is held like
 * any other; a close already held is left to its timer.
 */
export function vanishedTabs(state: TrackerState, openTabIds: readonly number[]): Observation[] {
	const open = new Set(openTabIds);
	const held = state.heldClose?.tabId;
	return Object.keys(state.tabs)
		.map(Number)
		.filter((tabId) => !open.has(tabId) && tabId !== held)
		.sort((a, b) => Number(a === state.focusedTabId) - Number(b === state.focusedTabId))
		.map((tabId): Observation => ({ kind: "close", tabId }));
}

/** The tracker's view of the browser on start-up, with no events: what was already open did not just open. */
export function seedTrackerState(tabs: { id?: number; url?: string; active?: boolean; windowFocused?: boolean }[]): TrackerState {
	const state = emptyTrackerState();
	for (const tab of tabs) {
		if (tab.id == null) continue;
		state.tabs[String(tab.id)] = tab.url ?? null;
		if (tab.active && tab.windowFocused) state.focusedTabId = tab.id;
	}
	return state;
}
