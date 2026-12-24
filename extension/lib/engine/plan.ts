import {
	normalizeTriggerDefinition,
	TAB_ACTIONS,
	TIMER_ACTIONS,
	TriggerDefinitionError,
	type TriggerAction,
	type TriggerDefinition,
} from "../../../shared/triggers/definition";
import type { LocalTrigger, RuntimeState, Snooze } from "../storage";
import type { BrowserTriggerView } from "../api";
import type { TrackerEvent } from "./tracker";

/** A trigger this browser runs: enabled, valid, and not switched off here. */
export type RunnableTrigger = {
	id: string;
	name: string;
	scope: "synced" | "local";
	definition: TriggerDefinition;
};

/**
 * The triggers to run, in the order they apply: synced ones first, then this
 * browser's, each in its list order. A definition this version of the
 * extension cannot read (made by a newer one) is skipped, not guessed at.
 */
export function runnableTriggers(
	synced: readonly BrowserTriggerView[],
	local: readonly LocalTrigger[],
	pausedHere: readonly string[],
): RunnableTrigger[] {
	const paused = new Set(pausedHere);
	const byPosition = <T extends { Position: number }>(list: readonly T[]) => [...list].sort((a, b) => a.Position - b.Position);
	const result: RunnableTrigger[] = [];

	const add = (trigger: BrowserTriggerView | LocalTrigger, scope: RunnableTrigger["scope"]) => {
		if (!trigger.Enabled) return;
		try {
			result.push({ id: trigger.Id, name: trigger.Name, scope, definition: normalizeTriggerDefinition(trigger.Definition) });
		} catch (error) {
			if (!(error instanceof TriggerDefinitionError)) throw error;
		}
	};

	for (const trigger of byPosition(synced)) if (!paused.has(trigger.Id)) add(trigger, "synced");
	for (const trigger of byPosition(local)) add(trigger, "local");
	return result;
}

export function hostOf(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return "";
	}
}

export function isSnoozed(snoozes: readonly Snooze[], triggerId: string, url: string, now: number): boolean {
	const host = hostOf(url);
	return snoozes.some((snooze) => snooze.triggerId === triggerId && snooze.host === host && snooze.until > now);
}

export type Candidate = { trigger: RunnableTrigger; event: TrackerEvent };

/**
 * The tracker's events that some trigger is listening for, in trigger order,
 * leaving out triggers still in their cooldown and ones snoozed on the
 * page's site. A trigger answers at most once per batch of events.
 */
export function candidatesFor(
	events: readonly TrackerEvent[],
	triggers: readonly RunnableTrigger[],
	runtime: RuntimeState,
	now: number,
): Candidate[] {
	const candidates: Candidate[] = [];
	for (const trigger of triggers) {
		const event = events.find((candidate) => candidate.triggerId === trigger.id && candidate.event === trigger.definition.event);
		if (event == null) continue;
		const lastFired = runtime.lastFired[trigger.id];
		if (lastFired != null && trigger.definition.cooldownMinutes > 0 && now - lastFired < trigger.definition.cooldownMinutes * 60_000) continue;
		if (isSnoozed(runtime.snoozes, trigger.id, event.url, now)) continue;
		candidates.push({ trigger, event });
	}
	return candidates;
}

export type PlannedAction = { trigger: RunnableTrigger; action: TriggerAction; tabId: number; url: string; from?: string | null };

/**
 * The actions of the triggers that fire, in order. When several fire at once
 * only the first timer change and the first change to each tab are kept:
 * two triggers cannot both start a timer, or redirect one tab two ways.
 */
export function planActions(firing: readonly Candidate[]): PlannedAction[] {
	const plan: PlannedAction[] = [];
	let timerTaken = false;
	const tabsTaken = new Set<number>();

	for (const { trigger, event } of firing) {
		for (const action of trigger.definition.actions) {
			if (TIMER_ACTIONS.includes(action.type)) {
				if (timerTaken) continue;
				timerTaken = true;
			}
			if (TAB_ACTIONS.includes(action.type)) {
				if (tabsTaken.has(event.tabId)) continue;
				tabsTaken.add(event.tabId);
			}
			plan.push({ trigger, action, tabId: event.tabId, url: event.url, from: event.from ?? null });
		}
	}

	// Timer changes first, so a redirect or a closed tab cannot interrupt them.
	const order = (action: TriggerAction) => TIMER_ACTIONS.includes(action.type) ? 0 : TAB_ACTIONS.includes(action.type) ? 2 : 1;
	return plan.map((item, index) => ({ item, index }))
		.sort((a, b) => order(a.item.action) - order(b.item.action) || a.index - b.index)
		.map(({ item }) => item);
}
