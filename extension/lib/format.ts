import type {
	TriggerAction,
	TriggerCondition,
	TriggerDefinition,
	TriggerEvent,
	UrlPattern,
} from "../../shared/triggers/definition";

/** `1:05:09` for a running timer. */
export function formatClock(totalSeconds: number): string {
	const seconds = Math.max(0, Math.floor(totalSeconds));
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const rest = seconds % 60;
	const pad = (value: number) => String(value).padStart(2, "0");
	return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}

/** `2h 05m`, `45m`, `0m`, for goal durations. */
export function formatDuration(totalSeconds: number): string {
	const minutes = Math.max(0, Math.round(totalSeconds / 60));
	const hours = Math.floor(minutes / 60);
	return hours > 0 ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`;
}

export function formatPercent(value: number): string {
	return `${Math.round(value)}%`;
}

export type Names = {
	bucket: (id: number) => string;
	tag: (id: number) => string;
	goal: (id: number) => string;
	/** A trigger's `HH:mm`, as the account writes times. */
	time: (value: string) => string;
};

const EVENT_WORDS: Record<TriggerEvent, string> = {
	open: "When a tab opens",
	focus: "When you switch to",
	leave: "When you leave",
	close: "When you close the last tab on",
};

export function describePattern(pattern: UrlPattern): string {
	switch (pattern.kind) {
		case "domain":
			return pattern.value;
		case "prefix":
			return `${pattern.value}…`;
		case "contains":
			return `“${pattern.value}”`;
		case "wildcard":
			return pattern.value;
		case "regex":
			return `/${pattern.value}/`;
	}
}

function list(items: string[]): string {
	if (items.length <= 1) return items[0] ?? "";
	return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

export function describeEvent(definition: TriggerDefinition): string {
	const sites = definition.match.include.map(describePattern);
	const shown = sites.length > 3 ? [...sites.slice(0, 3), `${sites.length - 3} more`] : sites;
	return `${EVENT_WORDS[definition.event]} ${list(shown)}`;
}

export function describeCondition(condition: TriggerCondition, names: Names): string {
	const comparison = (compare: "atLeast" | "under") => (compare === "atLeast" ? "at least" : "under");
	switch (condition.type) {
		case "group": {
			if (condition.conditions.length === 0) return "always";
			const parts = condition.conditions.map((child) => describeCondition(child, names));
			const joined = parts.join(condition.match === "any" ? " or " : " and ");
			return condition.match === "none" ? `not (${parts.join(" or ")})` : parts.length > 1 ? `(${joined})` : joined;
		}
		case "timeOfDay":
			return `between ${names.time(condition.from)} and ${names.time(condition.to)}`;
		case "weekday":
			return `on ${condition.days.map((day) => day.slice(0, 3)).join(", ")}`;
		case "timerRunning":
			return condition.running ? "a timer is running" : "no timer is running";
		case "timerBucket":
			return `the timer is on ${list(condition.bucketIds.map(names.bucket))}`;
		case "timerTag":
			return `the timer is tagged ${names.tag(condition.tagId)}`;
		case "timerDuration":
			return `the timer has run ${comparison(condition.compare)} ${condition.minutes} min`;
		case "goalStatus": {
			const status = condition.status === "over" ? "over its maximum" : condition.status;
			if (condition.scope === "goal") return `${names.goal(condition.goalId ?? 0)} is ${status}`;
			return condition.scope === "any" ? `any goal is ${status}` : `every goal is ${status}`;
		}
		case "goalProgress":
			return `${names.goal(condition.goalId)} is ${comparison(condition.compare)} ${condition.percent}% done`;
		case "dayCompletion":
			return `today is ${comparison(condition.compare)} ${condition.percent}% complete`;
		case "bucketTime":
			return `${names.bucket(condition.bucketId)} has ${comparison(condition.compare)} ${condition.minutes} min today`;
	}
}

export function describeAction(action: TriggerAction, names: Names): string {
	switch (action.type) {
		case "startTimer":
			return action.whenRunning === "keep"
				? `start ${names.bucket(action.bucketId)} unless a timer is running`
				: `start ${names.bucket(action.bucketId)}`;
		case "stopTimer":
			return action.bucketIds.length === 0 ? "stop the timer" : `stop ${list(action.bucketIds.map(names.bucket))}`;
		case "restoreTimer":
			return "go back to the previous timer";
		case "addTag":
			return `tag the timer ${names.tag(action.tagId)}`;
		case "redirect":
			return `go to ${action.url.replace(/^https?:\/\//, "")}`;
		case "pause":
			return action.continueMinutes > 0 ? `pause the page (${action.continueMinutes} min to continue)` : "block the page";
		case "closeTab":
			return "close the tab";
		case "notify":
			return `notify “${action.message}”`;
	}
}

/** One line for the trigger list: "When a tab opens youtube.com, if …: start Leisure". */
export function describeTrigger(definition: TriggerDefinition, names: Names): string {
	const condition = definition.conditions.conditions.length === 0 ? "" : `, if ${describeCondition(definition.conditions, names)}`;
	const actions = definition.actions.map((action) => describeAction(action, names)).join(", then ");
	return `${describeEvent(definition)}${condition}: ${actions}`;
}
