import { compileUrlPattern, matchesTriggerUrl, normalizeUrlPatternValue, UrlPatternError } from "./match";

/**
 * Browser triggers: rules the TimeHex browser extension (`extension/`) runs as
 * you browse. A trigger names an event ("a tab opened a matching page"), the
 * pages it applies to, conditions on the account's state (the running timer,
 * today's goals, the time of day), and the actions to take (start or stop a
 * timer, redirect the tab).
 *
 * A trigger lives either in the browser that made it or in the account, in
 * the `browser_triggers` table, so every browser signed in to the account runs
 * it. Both places hold the same `TriggerDefinition`, and this module is the
 * one place it is validated: the server calls `normalizeTriggerDefinition` on
 * every write, and the extension's editor calls it before saving either kind,
 * so a rule the server would refuse is refused before the round trip.
 *
 * It has no imports outside `shared/triggers/`, and none from Nuxt or Node,
 * because the extension bundles it by relative path.
 *
 * The definition is versioned (`version`), so a later shape can be told apart
 * from this one and migrated rather than misread.
 */

export const TRIGGER_DEFINITION_VERSION = 1;

/** How many triggers one account may keep in sync. */
export const MAX_SYNCED_TRIGGERS = 200;
/** Patterns per list (pages to match, pages to skip). */
export const MAX_URL_PATTERNS = 50;
/** Every condition, groups included, anywhere in the tree. */
export const MAX_CONDITIONS = 50;
/** Groups inside groups, counting the root. */
export const MAX_CONDITION_DEPTH = 4;
export const MAX_ACTIONS = 10;
export const MAX_COOLDOWN_MINUTES = 24 * 60;
export const MAX_NAME_LENGTH = 255;
export const MAX_NOTIFICATION_LENGTH = 255;
export const MAX_DESCRIPTION_LENGTH = 255;
export const MAX_REDIRECT_URL_LENGTH = 2048;
/** Bucket or tag ids one condition or action may list. */
export const MAX_ID_LIST_LENGTH = 100;
/** The serialized definition, so one row cannot grow without bound. */
export const MAX_DEFINITION_LENGTH = 32 * 1024;
/** Longest "continue anyway" window the pause page offers. */
export const MAX_CONTINUE_MINUTES = 240;

const MAX_INT32 = 2_147_483_647;

/**
 * What sets a trigger off.
 *
 * - `open`: a tab starts loading a matching page, coming from a page that did
 *   not match (or from nothing: a new tab, a link opened in one).
 * - `focus`: the page in front of you becomes a matching one — you switch to
 *   its tab or window, or the tab you are looking at navigates to it.
 * - `leave`: the page in front of you stops being a matching one — you switch
 *   away, navigate elsewhere, or close it.
 * - `close`: the last open tab on a matching page closes or navigates away.
 */
export const TRIGGER_EVENTS = ["open", "focus", "leave", "close"] as const;
export type TriggerEvent = (typeof TRIGGER_EVENTS)[number];

/** Events that act on a tab that is showing a matching page right now. */
export const TAB_EVENTS: readonly TriggerEvent[] = ["open", "focus"];

/**
 * How a pattern is compared with a page's address. Matching ignores letter
 * case throughout.
 *
 * - `domain`: the host is this domain or one of its subdomains
 *   (`youtube.com` matches `www.youtube.com` and `m.youtube.com`).
 * - `prefix`: the address starts with this text.
 * - `contains`: the address contains this text anywhere.
 * - `wildcard`: the whole address matches, `*` standing for any run of
 *   characters. A pattern without `://` is compared with the address minus
 *   its scheme, so `*.reddit.com/r/*` works.
 * - `regex`: a JavaScript regular expression, tested against the address.
 */
export const URL_PATTERN_KINDS = ["domain", "prefix", "contains", "wildcard", "regex"] as const;
export type UrlPatternKind = (typeof URL_PATTERN_KINDS)[number];

export type UrlPattern = { kind: UrlPatternKind; value: string };

/** Kinds whose test takes time in proportion to the address, whatever the pattern says. */
function matchesInLinearTime(pattern: UrlPattern): boolean {
	return pattern.kind === "domain" || pattern.kind === "prefix" || pattern.kind === "contains";
}

export type TriggerUrlMatch = {
	/** Pages the trigger applies to: any one of these. */
	include: UrlPattern[];
	/** Pages it never applies to, even when an `include` pattern matches. */
	exclude: UrlPattern[];
};

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const COMPARISONS = ["atLeast", "under"] as const;
/** `atLeast` is ≥, `under` is <, so the two together cover every value once. */
export type Comparison = (typeof COMPARISONS)[number];

/** The `Status` values of `GoalProgressView`: where a goal's time today sits against its range. */
export const GOAL_STATUSES = ["complete", "incomplete", "over"] as const;
export type TriggerGoalStatus = (typeof GOAL_STATUSES)[number];

export const GOAL_SCOPES = ["goal", "any", "every"] as const;
export type GoalScope = (typeof GOAL_SCOPES)[number];

export const GROUP_MATCHES = ["all", "any", "none"] as const;
export type GroupMatch = (typeof GROUP_MATCHES)[number];

/**
 * A condition on the account's state when the event happens. Times of day and
 * weekdays are read from the browser's clock; "today" for goals and buckets
 * is the account's day, as everywhere else in TimeHex.
 */
export type TriggerCondition =
	/** `all`: every condition holds. `any`: at least one. `none`: not one. An empty group holds. */
	| { type: "group"; match: GroupMatch; conditions: TriggerCondition[] }
	/** From `from` (inclusive) to `to` (exclusive), `HH:MM`, wrapping past midnight when `to` is earlier. */
	| { type: "timeOfDay"; from: string; to: string }
	| { type: "weekday"; days: Weekday[] }
	| { type: "timerRunning"; running: boolean }
	/** A timer is running, in one of these buckets. */
	| { type: "timerBucket"; bucketIds: number[] }
	/** A timer is running, carrying this tag. */
	| { type: "timerTag"; tagId: number }
	/** A timer is running, and has been for at least (or under) this long. */
	| { type: "timerDuration"; compare: Comparison; minutes: number }
	/**
	 * Today's goal status. `goal` asks about one goal (false when it does not
	 * count today); `any` holds when at least one of today's goals has the
	 * status, `every` when all of them do (and when there are none).
	 */
	| { type: "goalStatus"; scope: GoalScope; goalId: number | null; status: TriggerGoalStatus }
	/** Time on one goal today as a percentage of its minimum (or, without one, its maximum). */
	| { type: "goalProgress"; goalId: number; compare: Comparison; percent: number }
	/** Today's completion percentage, as the day report shows it. */
	| { type: "dayCompletion"; compare: Comparison; percent: number }
	/** Time logged in a bucket today, the running timer's time so far included. */
	| { type: "bucketTime"; bucketId: number; compare: Comparison; minutes: number };

export type TriggerConditionType = TriggerCondition["type"];
export type TriggerConditionGroup = Extract<TriggerCondition, { type: "group" }>;

export const TIMER_WHEN_RUNNING = ["switch", "keep"] as const;
export type TimerWhenRunning = (typeof TIMER_WHEN_RUNNING)[number];

export type TriggerAction =
	/**
	 * Start a timer in a bucket. When a timer is already running in another
	 * bucket, `switch` ends it there and starts this one; `keep` leaves it
	 * alone. A timer already running in this bucket is left as it is.
	 */
	| { type: "startTimer"; bucketId: number; tagIds: number[]; description: string; whenRunning: TimerWhenRunning }
	/** Stop the running timer — only when it runs in one of `bucketIds`, unless that list is empty. */
	| { type: "stopTimer"; bucketIds: number[] }
	/**
	 * Undo the last timer a trigger started: go back to the timer it replaced,
	 * or stop it if nothing was running before. Does nothing once the timer
	 * has been changed by hand (or by another device) since.
	 */
	| { type: "restoreTimer" }
	/** Add a tag to the running timer. */
	| { type: "addTag"; tagId: number }
	/** Send the tab to another address. */
	| { type: "redirect"; url: string }
	/**
	 * Send the tab to the extension's pause page, which says which trigger
	 * stopped it and shows today's goals. When `continueMinutes` is above 0
	 * it offers to carry on to the page, and holds the trigger off that site
	 * for that long.
	 */
	| { type: "pause"; continueMinutes: number }
	| { type: "closeTab" }
	/** A system notification. Browsers without notifications (Safari) show the badge instead. */
	| { type: "notify"; message: string };

export type TriggerActionType = TriggerAction["type"];

/** Actions that replace or remove the page; a trigger may have one. */
export const TAB_ACTIONS: readonly TriggerActionType[] = ["redirect", "pause", "closeTab"];
/** Actions that change which timer runs; a trigger may have one. */
export const TIMER_ACTIONS: readonly TriggerActionType[] = ["startTimer", "stopTimer", "restoreTimer"];

export type TriggerDefinition = {
	version: typeof TRIGGER_DEFINITION_VERSION;
	event: TriggerEvent;
	match: TriggerUrlMatch;
	/** The root group. Its `match` decides how the top-level conditions combine. */
	conditions: TriggerConditionGroup;
	actions: TriggerAction[];
	/** After firing, the trigger stays quiet this long. 0 means it can fire on every event. */
	cooldownMinutes: number;
};

/** Thrown when a definition (or a part of one) is malformed; `message` is written for the person editing it. */
export class TriggerDefinitionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TriggerDefinitionError";
	}
}

function fail(message: string): never {
	throw new TriggerDefinitionError(message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === "object" && !Array.isArray(value);
}

function readObject(value: unknown, what: string): Record<string, unknown> {
	if (!isPlainObject(value)) fail(`${what} must be an object.`);
	return value;
}

function readEnum<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
	if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
		fail(`${what} must be one of: ${allowed.join(", ")}.`);
	}
	return value as T;
}

function readId(value: unknown, what: string): number {
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_INT32) {
		fail(`${what} must be chosen.`);
	}
	return value;
}

function readIdList(value: unknown, what: string, options: { min: number }): number[] {
	const list = value ?? [];
	if (!Array.isArray(list)) fail(`${what} must be a list.`);
	if (list.length < options.min) fail(`Choose at least ${options.min === 1 ? "one" : options.min} ${what}.`);
	if (list.length > MAX_ID_LIST_LENGTH) fail(`Choose at most ${MAX_ID_LIST_LENGTH} ${what}.`);
	const ids = list.map((item) => readId(item, what));
	return [...new Set(ids)];
}

function readWholeNumber(value: unknown, what: string, min: number, max: number): number {
	if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
		fail(`${what} must be a whole number from ${min} to ${max}.`);
	}
	return value;
}

function readText(value: unknown, what: string, options: { max: number; required: boolean }): string {
	const text = value ?? "";
	if (typeof text !== "string") fail(`${what} must be text.`);
	const trimmed = text.trim();
	if (options.required && trimmed.length === 0) fail(`${what} can't be empty.`);
	if (trimmed.length > options.max) fail(`${what} can be at most ${options.max} characters.`);
	return trimmed;
}

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

function readTimeOfDay(value: unknown, what: string): string {
	if (typeof value !== "string" || !TIME_OF_DAY.test(value)) fail(`${what} must be a time like 09:30.`);
	return value;
}

/** Minutes since midnight for an `HH:MM` the validator accepted. */
export function minutesOfDay(time: string): number {
	const [hours, minutes] = time.split(":").map(Number);
	return (hours ?? 0) * 60 + (minutes ?? 0);
}

function normalizeUrlPattern(value: unknown, what: string): UrlPattern {
	const pattern = readObject(value, what);
	const kind = readEnum(pattern.kind, URL_PATTERN_KINDS, `${what}'s kind`);
	if (typeof pattern.value !== "string") fail(`${what} must have text to match.`);
	try {
		const normalized = { kind, value: normalizeUrlPatternValue(kind, pattern.value) };
		compileUrlPattern(normalized);
		return normalized;
	} catch (error) {
		if (error instanceof UrlPatternError) fail(`${what}: ${error.message}`);
		throw error;
	}
}

function normalizeUrlPatterns(value: unknown, what: string, options: { min: number }): UrlPattern[] {
	const list = value ?? [];
	if (!Array.isArray(list)) fail(`${what} must be a list.`);
	if (list.length < options.min) fail(`Add at least one website to match.`);
	if (list.length > MAX_URL_PATTERNS) fail(`${what} can have at most ${MAX_URL_PATTERNS} patterns.`);
	return list.map((item, index) => normalizeUrlPattern(item, `${what} pattern ${index + 1}`));
}

type ConditionBudget = { remaining: number };

function normalizeCondition(value: unknown, depth: number, budget: ConditionBudget): TriggerCondition {
	budget.remaining -= 1;
	if (budget.remaining < 0) fail(`A trigger can have at most ${MAX_CONDITIONS} conditions.`);

	const condition = readObject(value, "A condition");
	const type = condition.type;

	switch (type) {
		case "group": {
			if (depth > MAX_CONDITION_DEPTH) fail(`Groups can be nested at most ${MAX_CONDITION_DEPTH} deep.`);
			const match = readEnum(condition.match, GROUP_MATCHES, "A group's match");
			const children = condition.conditions ?? [];
			if (!Array.isArray(children)) fail("A group's conditions must be a list.");
			return {
				type,
				match,
				conditions: children.map((child) => normalizeCondition(child, depth + 1, budget)),
			};
		}
		case "timeOfDay": {
			const from = readTimeOfDay(condition.from, "The start time");
			const to = readTimeOfDay(condition.to, "The end time");
			if (from === to) fail("The start and end times must differ.");
			return { type, from, to };
		}
		case "weekday": {
			const days = condition.days;
			if (!Array.isArray(days) || days.length === 0) fail("Choose at least one day.");
			const chosen = new Set(days.map((day) => readEnum(day, WEEKDAYS, "A day")));
			return { type, days: WEEKDAYS.filter((day) => chosen.has(day)) };
		}
		case "timerRunning": {
			if (typeof condition.running !== "boolean") fail("Say whether the timer should be running.");
			return { type, running: condition.running };
		}
		case "timerBucket":
			return { type, bucketIds: readIdList(condition.bucketIds, "buckets", { min: 1 }) };
		case "timerTag":
			return { type, tagId: readId(condition.tagId, "The tag") };
		case "timerDuration":
			return {
				type,
				compare: readEnum(condition.compare, COMPARISONS, "The comparison"),
				minutes: readWholeNumber(condition.minutes, "The minutes", 0, 7 * 24 * 60),
			};
		case "goalStatus": {
			const scope = readEnum(condition.scope, GOAL_SCOPES, "Which goals");
			const status = readEnum(condition.status, GOAL_STATUSES, "The goal status");
			const goalId = scope === "goal" ? readId(condition.goalId, "The goal") : null;
			return { type, scope, goalId, status };
		}
		case "goalProgress":
			return {
				type,
				goalId: readId(condition.goalId, "The goal"),
				compare: readEnum(condition.compare, COMPARISONS, "The comparison"),
				percent: readWholeNumber(condition.percent, "The percentage", 0, 1000),
			};
		case "dayCompletion":
			return {
				type,
				compare: readEnum(condition.compare, COMPARISONS, "The comparison"),
				percent: readWholeNumber(condition.percent, "The percentage", 0, 100),
			};
		case "bucketTime":
			return {
				type,
				bucketId: readId(condition.bucketId, "The bucket"),
				compare: readEnum(condition.compare, COMPARISONS, "The comparison"),
				minutes: readWholeNumber(condition.minutes, "The minutes", 0, 24 * 60),
			};
		default:
			return fail(`Unknown condition: ${typeof type === "string" ? type : typeof type}.`);
	}
}

function normalizeRedirectUrl(value: unknown): string {
	const text = readText(value, "The redirect address", { max: MAX_REDIRECT_URL_LENGTH, required: true });
	let url: URL;
	try {
		url = new URL(text.includes("://") ? text : `https://${text}`);
	} catch {
		return fail("The redirect address isn't a web address.");
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") fail("The redirect address must start with https:// or http://.");
	if (url.username !== "" || url.password !== "") fail("The redirect address can't contain a user name or password.");
	return url.href;
}

function normalizeAction(value: unknown, index: number): TriggerAction {
	const action = readObject(value, `Action ${index + 1}`);
	const type = action.type;

	switch (type) {
		case "startTimer": {
			const whenRunning = action.whenRunning == null
				? "switch"
				: readEnum(action.whenRunning, TIMER_WHEN_RUNNING, "What to do when a timer is running");
			return {
				type,
				bucketId: readId(action.bucketId, "The bucket"),
				tagIds: readIdList(action.tagIds, "tags", { min: 0 }),
				description: readText(action.description, "The description", { max: MAX_DESCRIPTION_LENGTH, required: false }),
				whenRunning,
			};
		}
		case "stopTimer":
			return { type, bucketIds: readIdList(action.bucketIds, "buckets", { min: 0 }) };
		case "restoreTimer":
			return { type };
		case "addTag":
			return { type, tagId: readId(action.tagId, "The tag") };
		case "redirect":
			return { type, url: normalizeRedirectUrl(action.url) };
		case "pause":
			return {
				type,
				continueMinutes: action.continueMinutes == null
					? 0
					: readWholeNumber(action.continueMinutes, "The continue-anyway minutes", 0, MAX_CONTINUE_MINUTES),
			};
		case "closeTab":
			return { type };
		case "notify":
			return { type, message: readText(action.message, "The notification", { max: MAX_NOTIFICATION_LENGTH, required: true }) };
		default:
			return fail(`Unknown action: ${typeof type === "string" ? type : typeof type}.`);
	}
}

/**
 * Validates a trigger definition and returns it in canonical form: unknown
 * keys dropped, defaults filled in, lists de-duplicated, domains lower-cased.
 * Throws `TriggerDefinitionError` with a message for the person editing it.
 */
export function normalizeTriggerDefinition(value: unknown): TriggerDefinition {
	const definition = readObject(value, "The trigger");

	if (definition.version !== TRIGGER_DEFINITION_VERSION) {
		fail(`This trigger was made by a newer version of TimeHex (format ${String(definition.version)}). Update the extension or the server.`);
	}

	const event = readEnum(definition.event, TRIGGER_EVENTS, "The event");

	const match = readObject(definition.match, "The websites");
	const include = normalizeUrlPatterns(match.include, "Websites to match", { min: 1 });
	const exclude = normalizeUrlPatterns(match.exclude, "Websites to skip", { min: 0 });

	const root = definition.conditions == null
		? { type: "group", match: "all", conditions: [] }
		: definition.conditions;
	if (!isPlainObject(root) || root.type !== "group") fail("The conditions must be a group.");
	const conditions = normalizeCondition(root, 1, { remaining: MAX_CONDITIONS + 1 }) as TriggerConditionGroup;

	const rawActions = definition.actions;
	if (!Array.isArray(rawActions) || rawActions.length === 0) fail("Add at least one action.");
	if (rawActions.length > MAX_ACTIONS) fail(`A trigger can have at most ${MAX_ACTIONS} actions.`);
	const actions = rawActions.map((action, index) => normalizeAction(action, index));

	const tabActions = actions.filter((action) => TAB_ACTIONS.includes(action.type));
	if (tabActions.length > 1) fail("A trigger can redirect, pause or close the tab, but only one of them.");
	if (tabActions.length > 0 && !TAB_EVENTS.includes(event)) {
		fail("Redirecting, pausing or closing a tab only works when a page opens or comes into focus.");
	}
	if (actions.filter((action) => TIMER_ACTIONS.includes(action.type)).length > 1) {
		fail("A trigger can start, stop or restore the timer, but only one of them.");
	}

	const urlMatch = { include, exclude };
	// A redirect back into the trigger's own websites would loop. Only the
	// patterns that match in linear time are tried, because this also runs on
	// the server, where a regular expression or a wildcard pattern written to
	// backtrack would stall every request. A loop through one of those is
	// stopped as it runs: the extension acts on a tab only a few times a minute.
	if (exclude.every(matchesInLinearTime)) {
		const checkable = { include: include.filter(matchesInLinearTime), exclude };
		for (const action of actions) {
			if (action.type === "redirect" && matchesTriggerUrl(checkable, action.url)) {
				fail("The redirect address matches this trigger's own websites, so it would redirect forever.");
			}
		}
	}

	const cooldownMinutes = definition.cooldownMinutes == null
		? 0
		: readWholeNumber(definition.cooldownMinutes, "The cooldown", 0, MAX_COOLDOWN_MINUTES);

	const normalized: TriggerDefinition = {
		version: TRIGGER_DEFINITION_VERSION,
		event,
		match: urlMatch,
		conditions,
		actions,
		cooldownMinutes,
	};

	if (JSON.stringify(normalized).length > MAX_DEFINITION_LENGTH) {
		fail("This trigger is too large to save. Remove some patterns or conditions.");
	}

	return normalized;
}

/** A trigger's name, trimmed; throws `TriggerDefinitionError` when empty or too long. */
export function normalizeTriggerName(value: unknown): string {
	return readText(value, "The name", { max: MAX_NAME_LENGTH, required: true });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Trigger ids are UUIDs the creating client picks, so a trigger keeps its id when it moves between a browser and the account. */
export function parseTriggerId(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const lower = value.trim().toLowerCase();
	return UUID.test(lower) ? lower : null;
}

/** Every condition in the tree, groups included, depth first. */
export function flattenConditions(condition: TriggerCondition): TriggerCondition[] {
	return condition.type === "group"
		? [condition, ...condition.conditions.flatMap((child) => flattenConditions(child))]
		: [condition];
}
