import { describe, expect, it } from "vitest";
import {
	flattenConditions,
	MAX_CONDITIONS,
	MAX_DEFINITION_LENGTH,
	minutesOfDay,
	normalizeTriggerDefinition,
	normalizeTriggerName,
	parseTriggerId,
	TriggerDefinitionError,
	type TriggerDefinition,
} from "~~/shared/triggers/definition";

/** The smallest valid rule, with `overrides` laid over it. */
function definition(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		version: 1,
		event: "open",
		match: { include: [{ kind: "domain", value: "youtube.com" }] },
		actions: [{ type: "startTimer", bucketId: 3 }],
		...overrides,
	};
}

function refusal(value: unknown): string {
	try {
		normalizeTriggerDefinition(value);
	} catch (error) {
		expect(error).toBeInstanceOf(TriggerDefinitionError);
		return (error as Error).message;
	}
	throw new Error("expected the definition to be refused");
}

describe("normalizeTriggerDefinition", () => {
	it("fills in defaults and drops unknown keys", () => {
		const normalized = normalizeTriggerDefinition({ ...definition(), extra: true });

		expect(normalized).toEqual<TriggerDefinition>({
			version: 1,
			event: "open",
			match: { include: [{ kind: "domain", value: "youtube.com" }], exclude: [] },
			conditions: { type: "group", match: "all", conditions: [] },
			actions: [{ type: "startTimer", bucketId: 3, tagIds: [], description: "", whenRunning: "switch" }],
			cooldownMinutes: 0,
		});
	});

	it("is idempotent", () => {
		const once = normalizeTriggerDefinition(definition({
			conditions: {
				type: "group",
				match: "any",
				conditions: [
					{ type: "timeOfDay", from: "22:00", to: "06:00" },
					{ type: "weekday", days: ["sunday", "monday", "monday"] },
					{ type: "goalStatus", scope: "every", status: "complete", goalId: 99 },
				],
			},
		}));
		expect(normalizeTriggerDefinition(once)).toEqual(once);
		// Days come back in week order without repeats; a goal id is kept
		// only for a single-goal condition.
		expect(once.conditions.conditions[1]).toEqual({ type: "weekday", days: ["monday", "sunday"] });
		expect(once.conditions.conditions[2]).toEqual({ type: "goalStatus", scope: "every", goalId: null, status: "complete" });
	});

	it("accepts every condition and action kind", () => {
		const normalized = normalizeTriggerDefinition(definition({
			event: "focus",
			match: {
				include: [
					{ kind: "domain", value: "https://www.Reddit.com/r/all" },
					{ kind: "prefix", value: "https://news.ycombinator.com/item" },
					{ kind: "contains", value: "watch?v=" },
					{ kind: "wildcard", value: "*.example.com/*" },
					{ kind: "regex", value: "^https://(www\\.)?twitter\\.com/" },
				],
				exclude: [{ kind: "domain", value: "old.reddit.com" }],
			},
			conditions: {
				type: "group",
				match: "all",
				conditions: [
					{ type: "timerRunning", running: true },
					{ type: "timerBucket", bucketIds: [1, 2, 2] },
					{ type: "timerTag", tagId: 4 },
					{ type: "timerDuration", compare: "atLeast", minutes: 30 },
					{ type: "goalStatus", scope: "goal", goalId: 5, status: "incomplete" },
					{ type: "goalProgress", goalId: 5, compare: "under", percent: 50 },
					{ type: "dayCompletion", compare: "atLeast", percent: 80 },
					{ type: "bucketTime", bucketId: 1, compare: "under", minutes: 60 },
					{ type: "group", match: "none", conditions: [{ type: "weekday", days: ["saturday"] }] },
				],
			},
			actions: [
				{ type: "addTag", tagId: 4 },
				{ type: "pause", continueMinutes: 5 },
				{ type: "notify", message: "  Back to work  " },
			],
			cooldownMinutes: 10,
		}));

		expect(normalized.match.include[0]).toEqual({ kind: "domain", value: "www.reddit.com" });
		expect(normalized.conditions.conditions[1]).toEqual({ type: "timerBucket", bucketIds: [1, 2] });
		expect(normalized.actions[2]).toEqual({ type: "notify", message: "Back to work" });
		expect(flattenConditions(normalized.conditions)).toHaveLength(11);
	});

	it.each([
		["a newer format", definition({ version: 2 }), "newer version"],
		["an unknown event", definition({ event: "hover" }), "event"],
		["no websites", definition({ match: { include: [] } }), "at least one website"],
		["a malformed domain", definition({ match: { include: [{ kind: "domain", value: "not a domain" }] } }), "domain"],
		["a regex that does not compile", definition({ match: { include: [{ kind: "regex", value: "(" }] } }), "regular expression"],
		["no actions", definition({ actions: [] }), "at least one action"],
		["an unknown action", definition({ actions: [{ type: "launchRocket" }] }), "Unknown action"],
		["an unknown condition", definition({ conditions: { type: "group", match: "all", conditions: [{ type: "moonPhase" }] } }), "Unknown condition"],
		["a root that is not a group", definition({ conditions: { type: "weekday", days: ["monday"] } }), "group"],
		["an empty time window", definition({ conditions: { type: "group", match: "all", conditions: [{ type: "timeOfDay", from: "09:00", to: "09:00" }] } }), "differ"],
		["a malformed time", definition({ conditions: { type: "group", match: "all", conditions: [{ type: "timeOfDay", from: "9am", to: "17:00" }] } }), "09:30"],
		["a single-goal condition without a goal", definition({ conditions: { type: "group", match: "all", conditions: [{ type: "goalStatus", scope: "goal", status: "complete" }] } }), "goal"],
		["a fractional bucket id", definition({ actions: [{ type: "startTimer", bucketId: 1.5 }] }), "bucket"],
		["a redirect on leave", definition({ event: "leave", actions: [{ type: "redirect", url: "https://example.com" }] }), "opens or comes into focus"],
		["two tab actions", definition({ actions: [{ type: "closeTab" }, { type: "pause" }] }), "only one of them"],
		["two timer actions", definition({ actions: [{ type: "stopTimer" }, { type: "restoreTimer" }] }), "only one of them"],
		["a redirect into its own pattern", definition({ actions: [{ type: "redirect", url: "https://m.youtube.com/feed" }] }), "redirect forever"],
		["a redirect to another scheme", definition({ actions: [{ type: "redirect", url: "ftp://example.com/" }] }), "https://"],
		["a script as a redirect", definition({ actions: [{ type: "redirect", url: "javascript:alert(1)" }] }), "web address"],
		["a redirect carrying a password", definition({ actions: [{ type: "redirect", url: "https://me:secret@example.com/" }] }), "password"],
		["a negative cooldown", definition({ cooldownMinutes: -1 }), "cooldown"],
		["an empty notification", definition({ actions: [{ type: "notify", message: "   " }] }), "empty"],
	])("refuses %s", (_, value, message) => {
		expect(refusal(value)).toContain(message);
	});

	it("never runs a regular expression or a wildcard pattern to check a redirect", () => {
		// Each would take minutes against this address if it were tried.
		const slow = "a".repeat(2000) + "!";
		const redirect = { type: "redirect", url: `https://example.com/${slow}` };
		for (const pattern of [{ kind: "regex", value: "(a+)+$" }, { kind: "wildcard", value: "*a*a*a*a*a*a*a*a*a*a*a*a*b" }]) {
			const started = Date.now();
			expect(() => normalizeTriggerDefinition(definition({ match: { include: [pattern] }, actions: [redirect] }))).not.toThrow();
			expect(() => normalizeTriggerDefinition(definition({
				match: { include: [{ kind: "domain", value: "example.com" }], exclude: [pattern] },
				actions: [redirect],
			}))).not.toThrow();
			expect(Date.now() - started).toBeLessThan(1000);
		}
		// The linear kinds are still checked.
		expect(refusal(definition({
			match: { include: [{ kind: "regex", value: "(a+)+$" }, { kind: "prefix", value: "https://example.com/" }] },
			actions: [redirect],
		}))).toContain("redirect forever");
	});

	it("caps nesting and the number of conditions", () => {
		const nested = (depth: number): Record<string, unknown> =>
			depth === 0 ? { type: "timerRunning", running: true } : { type: "group", match: "all", conditions: [nested(depth - 1)] };
		expect(() => normalizeTriggerDefinition(definition({ conditions: nested(4) }))).not.toThrow();
		expect(refusal(definition({ conditions: nested(5) }))).toContain("nested");

		const many = Array.from({ length: MAX_CONDITIONS + 1 }, () => ({ type: "timerRunning", running: true }));
		expect(refusal(definition({ conditions: { type: "group", match: "all", conditions: many } }))).toContain(`${MAX_CONDITIONS} conditions`);
	});

	it("refuses a definition too large to store", () => {
		const patterns = Array.from({ length: 50 }, (_, index) => ({ kind: "contains", value: `${index}`.padEnd(490, "x") }));
		expect(() => normalizeTriggerDefinition(definition({ match: { include: patterns } }))).not.toThrow();
		expect(refusal(definition({ match: { include: patterns, exclude: patterns } }))).toContain("too large");
		expect(MAX_DEFINITION_LENGTH).toBe(32 * 1024);
	});

	it("canonicalizes a redirect address", () => {
		const normalized = normalizeTriggerDefinition(definition({ actions: [{ type: "redirect", url: "example.com/focus" }] }));
		expect(normalized.actions[0]).toEqual({ type: "redirect", url: "https://example.com/focus" });
	});
});

describe("normalizeTriggerName", () => {
	it("trims and bounds the name", () => {
		expect(normalizeTriggerName("  YouTube  ")).toBe("YouTube");
		expect(() => normalizeTriggerName(" ")).toThrow(TriggerDefinitionError);
		expect(() => normalizeTriggerName("x".repeat(256))).toThrow(TriggerDefinitionError);
		expect(() => normalizeTriggerName(7)).toThrow(TriggerDefinitionError);
	});
});

describe("parseTriggerId", () => {
	it("accepts a UUID in either case and nothing else", () => {
		expect(parseTriggerId("6F1C2F9E-5A43-4C1E-9D3A-2B7C8E9F0A11")).toBe("6f1c2f9e-5a43-4c1e-9d3a-2b7c8e9f0a11");
		expect(parseTriggerId("6f1c2f9e5a434c1e9d3a2b7c8e9f0a11")).toBeNull();
		expect(parseTriggerId(42)).toBeNull();
		expect(parseTriggerId(undefined)).toBeNull();
	});
});

describe("minutesOfDay", () => {
	it("reads HH:MM", () => {
		expect(minutesOfDay("00:00")).toBe(0);
		expect(minutesOfDay("09:30")).toBe(570);
		expect(minutesOfDay("23:59")).toBe(1439);
	});
});
