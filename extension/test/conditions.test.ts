import { describe, expect, it } from "vitest";
import { conditionNeeds, evaluateCondition, type ConditionContext } from "../lib/engine/conditions";
import type { TriggerCondition } from "../../shared/triggers/definition";
import { flow, whatNext } from "./helpers";

// Wednesday 14:30 local time.
const WEDNESDAY_AFTERNOON = new Date(2026, 11, 23, 14, 30);

function context(overrides: Partial<ConditionContext> = {}): ConditionContext {
	return {
		now: WEDNESDAY_AFTERNOON,
		serverNowSeconds: 1_800_000_000 + 45 * 60,
		flow: flow(),
		whatNext: whatNext([{ Status: "complete", Duration: 3600 }, { Status: "incomplete", Duration: 1800 }], 62.5),
		bucketSeconds: (id) => (id === 3 ? 5400 : 0),
		...overrides,
	};
}

const group = (match: "all" | "any" | "none", conditions: TriggerCondition[]): TriggerCondition => ({ type: "group", match, conditions });

describe("evaluateCondition", () => {
	it.each<[string, TriggerCondition, boolean]>([
		["inside a time window", { type: "timeOfDay", from: "09:00", to: "17:00" }, true],
		["at a window's exclusive end", { type: "timeOfDay", from: "09:00", to: "14:30" }, false],
		["outside a window wrapping midnight", { type: "timeOfDay", from: "22:00", to: "06:00" }, false],
		["on a listed weekday", { type: "weekday", days: ["wednesday"] }, true],
		["on an unlisted weekday", { type: "weekday", days: ["saturday", "sunday"] }, false],
		["a running timer", { type: "timerRunning", running: true }, true],
		["the timer's bucket", { type: "timerBucket", bucketIds: [1, 3] }, true],
		["another bucket", { type: "timerBucket", bucketIds: [1] }, false],
		["the timer's tag", { type: "timerTag", tagId: 7 }, true],
		["a run of at least 45 minutes", { type: "timerDuration", compare: "atLeast", minutes: 45 }, true],
		["a run under 45 minutes", { type: "timerDuration", compare: "under", minutes: 45 }, false],
		["one goal complete", { type: "goalStatus", scope: "goal", goalId: 1, status: "complete" }, true],
		["a goal not counted today", { type: "goalStatus", scope: "goal", goalId: 9, status: "complete" }, false],
		["any goal incomplete", { type: "goalStatus", scope: "any", goalId: null, status: "incomplete" }, true],
		["every goal complete", { type: "goalStatus", scope: "every", goalId: null, status: "complete" }, false],
		["progress under half", { type: "goalProgress", goalId: 2, compare: "under", percent: 51 }, true],
		["progress at least half", { type: "goalProgress", goalId: 2, compare: "atLeast", percent: 50 }, true],
		["today under 70%", { type: "dayCompletion", compare: "under", percent: 70 }, true],
		["90 minutes in a bucket", { type: "bucketTime", bucketId: 3, compare: "atLeast", minutes: 90 }, true],
		["nothing in a bucket", { type: "bucketTime", bucketId: 4, compare: "atLeast", minutes: 1 }, false],
	])("judges %s", (_, condition, expected) => {
		expect(evaluateCondition(condition, context())).toBe(expected);
	});

	it("wraps a time window past midnight", () => {
		const late = context({ now: new Date(2026, 11, 23, 23, 15) });
		const early = context({ now: new Date(2026, 11, 24, 5, 59) });
		const window: TriggerCondition = { type: "timeOfDay", from: "22:00", to: "06:00" };
		expect(evaluateCondition(window, late)).toBe(true);
		expect(evaluateCondition(window, early)).toBe(true);
	});

	it("says a stopped timer is in no bucket and has no tags", () => {
		const stopped = context({ flow: flow({ IsRunning: false, StartTime: null, TimeBucketId: null, Tags: [] }) });
		expect(evaluateCondition({ type: "timerRunning", running: false }, stopped)).toBe(true);
		expect(evaluateCondition({ type: "timerBucket", bucketIds: [3] }, stopped)).toBe(false);
		expect(evaluateCondition({ type: "timerDuration", compare: "under", minutes: 5 }, stopped)).toBe(false);
	});

	it("holds every goal complete on a day with no goals", () => {
		expect(evaluateCondition({ type: "goalStatus", scope: "every", goalId: null, status: "complete" }, context({ whatNext: whatNext([]) }))).toBe(true);
	});

	it("combines groups", () => {
		const yes: TriggerCondition = { type: "timerRunning", running: true };
		const no: TriggerCondition = { type: "timerRunning", running: false };
		expect(evaluateCondition(group("all", [yes, no]), context())).toBe(false);
		expect(evaluateCondition(group("any", [yes, no]), context())).toBe(true);
		expect(evaluateCondition(group("none", [no]), context())).toBe(true);
		expect(evaluateCondition(group("all", []), context())).toBe(true);
		expect(evaluateCondition(group("none", []), context())).toBe(true);
	});

	it("treats what the server could not say as unknown, so nothing fires on a guess", () => {
		const offline = context({ flow: undefined, whatNext: undefined, bucketSeconds: () => undefined });
		const timer: TriggerCondition = { type: "timerRunning", running: true };
		const clock: TriggerCondition = { type: "weekday", days: ["wednesday"] };
		expect(evaluateCondition(timer, offline)).toBeNull();
		expect(evaluateCondition({ type: "dayCompletion", compare: "under", percent: 50 }, offline)).toBeNull();
		expect(evaluateCondition({ type: "bucketTime", bucketId: 3, compare: "under", minutes: 1 }, offline)).toBeNull();
		// A "none" of an unknown stays unknown rather than turning true.
		expect(evaluateCondition(group("none", [timer]), offline)).toBeNull();
		// An "any" with one known true holds anyway, an "all" with a known false fails anyway.
		expect(evaluateCondition(group("any", [timer, clock]), offline)).toBe(true);
		expect(evaluateCondition(group("all", [timer, { type: "weekday", days: ["monday"] }]), offline)).toBe(false);
		expect(evaluateCondition(group("all", [timer, clock]), offline)).toBeNull();
	});
});

describe("conditionNeeds", () => {
	it("asks only for what the conditions read", () => {
		expect(conditionNeeds({ type: "group", match: "all", conditions: [{ type: "weekday", days: ["monday"] }] }))
			.toEqual({ flow: false, whatNext: false, bucketTotals: false });
		expect(conditionNeeds({
			type: "group",
			match: "any",
			conditions: [{ type: "group", match: "all", conditions: [{ type: "dayCompletion", compare: "under", percent: 5 }] }],
		})).toEqual({ flow: false, whatNext: true, bucketTotals: false });
		expect(conditionNeeds({ type: "group", match: "all", conditions: [{ type: "bucketTime", bucketId: 1, compare: "under", minutes: 1 }] }))
			.toEqual({ flow: true, whatNext: false, bucketTotals: true });
	});
});
