import {
	TRIGGER_DEFINITION_VERSION,
	type TriggerAction,
	type TriggerActionType,
	type TriggerCondition,
	type TriggerConditionType,
	type TriggerDefinition,
} from "../../shared/triggers/definition";
import type { ClockFormat } from "../../shared/utils/clockFormat";
import type { Bucket, Goal, Tag } from "./api";

/** The account's buckets, tags and goals, for the editor's pickers, and the clock its times are typed with. Empty and automatic when signed out. */
export type Catalog = { buckets: Bucket[]; tags: Tag[]; goals: Goal[]; clockFormat: ClockFormat };

export const CONDITION_CHOICES: { type: TriggerConditionType; label: string; needsAccount: boolean }[] = [
	{ type: "timeOfDay", label: "Time of day", needsAccount: false },
	{ type: "weekday", label: "Day of the week", needsAccount: false },
	{ type: "timerRunning", label: "A timer is (not) running", needsAccount: true },
	{ type: "timerBucket", label: "The timer's bucket", needsAccount: true },
	{ type: "timerTag", label: "The timer's tag", needsAccount: true },
	{ type: "timerDuration", label: "How long the timer has run", needsAccount: true },
	{ type: "goalStatus", label: "Goal status", needsAccount: true },
	{ type: "goalProgress", label: "Progress on a goal", needsAccount: true },
	{ type: "dayCompletion", label: "Today's completion", needsAccount: true },
	{ type: "bucketTime", label: "Time in a bucket today", needsAccount: true },
	{ type: "group", label: "Group of conditions", needsAccount: false },
];

export const ACTION_CHOICES: { type: TriggerActionType; label: string; needsAccount: boolean; tab: boolean }[] = [
	{ type: "startTimer", label: "Start a timer", needsAccount: true, tab: false },
	{ type: "stopTimer", label: "Stop the timer", needsAccount: true, tab: false },
	{ type: "restoreTimer", label: "Go back to the previous timer", needsAccount: true, tab: false },
	{ type: "addTag", label: "Tag the running timer", needsAccount: true, tab: false },
	{ type: "redirect", label: "Redirect the tab", needsAccount: false, tab: true },
	{ type: "pause", label: "Pause the page", needsAccount: false, tab: true },
	{ type: "closeTab", label: "Close the tab", needsAccount: false, tab: true },
	{ type: "notify", label: "Show a notification", needsAccount: false, tab: false },
];

/** A new condition of `type`, filled in with the first bucket, tag or goal where it needs one. */
export function newCondition(type: TriggerConditionType, catalog: Catalog): TriggerCondition {
	const bucket = catalog.buckets[0]?.Id ?? 0;
	const tag = catalog.tags[0]?.Id ?? 0;
	const goal = catalog.goals[0]?.Id ?? 0;
	switch (type) {
		case "group":
			return { type, match: "any", conditions: [] };
		case "timeOfDay":
			return { type, from: "09:00", to: "17:00" };
		case "weekday":
			return { type, days: ["monday", "tuesday", "wednesday", "thursday", "friday"] };
		case "timerRunning":
			return { type, running: true };
		case "timerBucket":
			return { type, bucketIds: bucket ? [bucket] : [] };
		case "timerTag":
			return { type, tagId: tag };
		case "timerDuration":
			return { type, compare: "atLeast", minutes: 30 };
		case "goalStatus":
			return { type, scope: "any", goalId: null, status: "incomplete" };
		case "goalProgress":
			return { type, goalId: goal, compare: "under", percent: 100 };
		case "dayCompletion":
			return { type, compare: "under", percent: 100 };
		case "bucketTime":
			return { type, bucketId: bucket, compare: "atLeast", minutes: 60 };
	}
}

export function newAction(type: TriggerActionType, catalog: Catalog): TriggerAction {
	switch (type) {
		case "startTimer":
			return { type, bucketId: catalog.buckets[0]?.Id ?? 0, tagIds: [], description: "", whenRunning: "switch" };
		case "stopTimer":
			return { type, bucketIds: [] };
		case "restoreTimer":
			return { type };
		case "addTag":
			return { type, tagId: catalog.tags[0]?.Id ?? 0 };
		case "redirect":
			return { type, url: "" };
		case "pause":
			return { type, continueMinutes: 5 };
		case "closeTab":
			return { type };
		case "notify":
			return { type, message: "" };
	}
}

export type Template = { id: string; label: string; description: string; build: (catalog: Catalog, server: string | null) => { name: string; definition: TriggerDefinition } };

function base(event: TriggerDefinition["event"], domain: string): Omit<TriggerDefinition, "actions"> {
	return {
		version: TRIGGER_DEFINITION_VERSION,
		event,
		match: { include: [{ kind: "domain", value: domain }], exclude: [] },
		conditions: { type: "group", match: "all", conditions: [] },
		cooldownMinutes: 0,
	};
}

export const TEMPLATES: Template[] = [
	{
		id: "blank",
		label: "Blank trigger",
		description: "Start from nothing.",
		build: (catalog) => ({ name: "New trigger", definition: { ...base("open", "example.com"), actions: [newAction("notify", catalog)] } }),
	},
	{
		id: "track",
		label: "Track time on a site",
		description: "Start a timer when you open a site.",
		build: (catalog) => ({ name: "Track GitHub", definition: { ...base("open", "github.com"), actions: [newAction("startTimer", catalog)], cooldownMinutes: 5 } }),
	},
	{
		id: "goals-first",
		label: "Goals before distractions",
		description: "Pause a site while any of today's goals is unfinished.",
		build: () => ({
			name: "YouTube after goals",
			definition: {
				...base("open", "youtube.com"),
				conditions: { type: "group", match: "all", conditions: [{ type: "goalStatus", scope: "any", goalId: null, status: "incomplete" }] },
				actions: [{ type: "pause", continueMinutes: 5 }],
			},
		}),
	},
	{
		id: "work-hours",
		label: "Redirect during work hours",
		description: "Send a site to TimeHex on weekdays from 9 to 5.",
		build: (_, server) => ({
			name: "No Reddit at work",
			definition: {
				...base("open", "reddit.com"),
				conditions: {
					type: "group",
					match: "all",
					conditions: [
						{ type: "weekday", days: ["monday", "tuesday", "wednesday", "thursday", "friday"] },
						{ type: "timeOfDay", from: "09:00", to: "17:00" },
					],
				},
				actions: [{ type: "redirect", url: `${server ?? "https://timehex.net"}/dashboard` }],
			},
		}),
	},
	{
		id: "back",
		label: "Back to the previous timer",
		description: "When the last tab on a site closes, return to the timer it replaced.",
		build: () => ({ name: "Done with GitHub", definition: { ...base("close", "github.com"), actions: [{ type: "restoreTimer" }] } }),
	},
];

/** A deep copy, so the editor never edits the stored trigger in place. */
export function cloneDefinition(definition: TriggerDefinition): TriggerDefinition {
	return JSON.parse(JSON.stringify(definition)) as TriggerDefinition;
}
