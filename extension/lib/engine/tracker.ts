import { matchesTriggerUrl } from "../../../shared/triggers/match";
import type { TriggerEvent, TriggerUrlMatch } from "../../../shared/triggers/definition";

/**
 * Turns what the browser reports about tabs into trigger events. It is pure:
 * the background keeps `TrackerState` in session storage (a Manifest V3
 * background can be stopped between events) and feeds each report through
 * `observe`.
 *
 * The events, per trigger (see `TRIGGER_EVENTS`):
 * - `open`: a tab moves to a matching page from one that did not match.
 * - `focus`: the page in front of you becomes a matching one.
 * - `leave`: the page in front of you stops being a matching one.
 * - `close`: no open tab shows a matching page any more.
 *
 * "In front of you" is the active tab of the browser window last focused.
 * Switching to another application is not leaving: the browser cannot tell
 * whether its window is still on screen.
 */

export type TrackedTrigger = { id: string; match: TriggerUrlMatch };

export type TrackerState = {
	/** Each open tab's address, null for a page no trigger can match (a new tab, the browser's own pages). */
	tabs: Record<string, string | null>;
	focusedTabId: number | null;
};

export type Observation =
	/** A tab's address changed (a navigation, or a page changing its own address). */
	| { kind: "navigate"; tabId: number; url: string | null }
	/** A different tab is now in front: activated in the focused window, or its window was focused. */
	| { kind: "focus"; tabId: number; url?: string | null }
	| { kind: "close"; tabId: number };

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

export function observe(
	state: TrackerState,
	observation: Observation,
	triggers: readonly TrackedTrigger[],
): { state: TrackerState; events: TrackerEvent[] } {
	const departures: TrackerEvent[] = [];
	const arrivals: TrackerEvent[] = [];
	const key = String(observation.tabId);

	switch (observation.kind) {
		case "navigate": {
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
			const tabs = observation.url === undefined ? state.tabs : { ...state.tabs, [key]: observation.url };
			const previousId = state.focusedTabId;
			if (previousId === observation.tabId) return { state: { ...state, tabs }, events: [] };
			const previous = previousId == null ? null : tabs[String(previousId)] ?? null;
			const next = tabs[key] ?? null;

			for (const trigger of triggers) {
				const before = matches(trigger, previous);
				const after = matches(trigger, next);
				if (before && !after) departures.push({ triggerId: trigger.id, event: "leave", tabId: previousId!, url: previous! });
				else if (!before && after) arrivals.push({ triggerId: trigger.id, event: "focus", tabId: observation.tabId, url: next! });
			}
			return { state: { tabs, focusedTabId: observation.tabId }, events: [...departures, ...arrivals] };
		}

		case "close": {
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
			return { state: { tabs, focusedTabId: focused ? null : state.focusedTabId }, events: departures };
		}
	}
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
