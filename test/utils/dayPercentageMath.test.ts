import { describe, expect, it } from "vitest";
import {
	dayPercentageParts,
	finiteDayPercentage,
	finitePercentage,
	goalDayStatus,
	goalPercentageShare,
	isPercentageCalculationType,
	sumGoalDuration,
	type GoalProgress,
} from "~~/app/utils/server/dayPercentageMath";

// ---------------------------------------------------------------------------
// The oracle. These are the two copies of the formula as they stood in
// `PercentageService` on main at 3019598, before the extraction, kept verbatim
// apart from being lifted out of the class (with `finitePercentage`, which the
// extraction moved too). The property tests below run thousands
// of goal sets through both and require the *same bits* back (`Object.is`, so
// NaN, -0 and Infinity count), which is what "the refactor changes no result"
// means for floating-point arithmetic.
// ---------------------------------------------------------------------------

type LegacyGoalStatus = { min: number | null; max: number | null; duration: number; weight: number; status: string; complete: boolean };

/** The status block from `calculateDayPercentageFromRange`, verbatim. */
function legacyStatus(sum: number, timeGoalMinRange: number | null, timeGoalMaxRange: number | null, markIncompleteAsFail: boolean) {
	let goalStatus = "incomplete";
	let goalComplete = false;
	if (
		(timeGoalMaxRange == null || sum <= timeGoalMaxRange) &&
		(timeGoalMinRange == null || sum >= timeGoalMinRange)
	) {
		goalComplete = true;
		goalStatus = "complete";
	} else if (timeGoalMaxRange != null && sum > timeGoalMaxRange) {
		goalStatus = "over";
	}

	if (goalStatus === "incomplete" && markIncompleteAsFail) {
		goalStatus = "fail";
	}
	return { status: goalStatus, complete: goalComplete };
}

function legacyFinitePercentage(numerator: number, denominator: number): number {
	if (!(denominator > 0) || !Number.isFinite(numerator) || !Number.isFinite(denominator)) return 0;
	const result = numerator / denominator * 100;
	return Number.isFinite(result) ? result : 0;
}

/** The tail of `calculateDayPercentageFromRange`, verbatim. */
function legacyTotal(goalStatuses: LegacyGoalStatus[], calculationType: string | undefined): number {
	if (calculationType === "weight_per_goal" || (calculationType === "weight_per_minute" && !goalStatuses.some(goal => (goal.min ?? 0) * goal.weight > 0))) {
		if (goalStatuses.length === 0) return 0;
		let completedGoals = 0;
		let goalWeightDenominator = 0;
		for (const goal of goalStatuses) {
			goalWeightDenominator += goal.weight;
			if (goal.complete) {
				completedGoals += goal.weight;
			} else {
				if (goal.max != null && goal.duration > goal.max && goal.max > 0) {
					completedGoals -= goal.weight * (goal.duration - goal.max) / goal.max;
				} else if (goal.min != null && goal.duration < goal.min && goal.min > 0) {
					completedGoals += goal.weight * goal.duration / goal.min;
				}
			}
		}
		return legacyFinitePercentage(completedGoals, goalWeightDenominator);
	}

	if (calculationType === "weight_per_minute") {
		if (goalStatuses.length === 0) return 0;
		let minimumGoalTime = 0;
		let actualGoalTime = 0;
		for (const goal of goalStatuses) {
			minimumGoalTime += (goal.min ?? 0) * goal.weight;
			if (goal.status === "complete") {
				actualGoalTime += (goal.min ?? 0) * goal.weight;
			}
			else if (goal.status === "over") {
				actualGoalTime -= (goal.duration - (goal.max ?? 0)) * goal.weight;
			}
			else {
				actualGoalTime += goal.duration * goal.weight;
			}
		}
		return legacyFinitePercentage(actualGoalTime, minimumGoalTime);
	}

	return 0;
}

function legacyIsComplete(duration: number, min: number | null, max: number | null): boolean {
	return (max == null || duration <= max) && (min == null || duration >= min);
}

/** `completionAt` from the completion series, verbatim apart from taking durations directly. */
function legacyCompletionAt(goals: GoalProgress[], calculationType: string | null): number {
	if (goals.length === 0) return 0;

	if (calculationType === "weight_per_goal" || (calculationType === "weight_per_minute" && !goals.some(goal => (goal.min ?? 0) * goal.weight > 0))) {
		let denominator = 0;
		let numerator = 0;
		for (const goal of goals) {
			denominator += goal.weight;
			const duration = goal.duration;
			if (legacyIsComplete(duration, goal.min, goal.max)) {
				numerator += goal.weight;
			} else if (goal.max != null && duration > goal.max && goal.max > 0) {
				numerator -= (goal.weight * (duration - goal.max)) / goal.max;
			} else if (goal.min != null && duration < goal.min && goal.min > 0) {
				numerator += (goal.weight * duration) / goal.min;
			}
		}
		return denominator > 0 ? legacyRound(legacyFinitePercentage(numerator, denominator)) : 0;
	}

	if (calculationType === "weight_per_minute") {
		let denominator = 0;
		let numerator = 0;
		for (const goal of goals) {
			denominator += (goal.min ?? 0) * goal.weight;
			const duration = goal.duration;
			if (legacyIsComplete(duration, goal.min, goal.max)) {
				numerator += (goal.min ?? 0) * goal.weight;
			} else if (goal.max != null && duration > goal.max) {
				numerator -= (duration - goal.max) * goal.weight;
			} else {
				numerator += duration * goal.weight;
			}
		}
		return denominator > 0 ? legacyRound(legacyFinitePercentage(numerator, denominator)) : 0;
	}

	return 0;
}

function legacyRound(value: number): number {
	return Math.round(value * 100) / 100;
}

// The new code, assembled exactly as the two call sites now assemble it.

function newTotal(goals: GoalProgress[], calculationType: string | undefined): number {
	if (!isPercentageCalculationType(calculationType)) return 0;
	if (goals.length === 0) return 0;
	const { numerator, denominator } = dayPercentageParts(goals, calculationType);
	return finitePercentage(numerator, denominator);
}

function newCompletionAt(goals: GoalProgress[], calculationType: string | null): number {
	if (goals.length === 0 || !isPercentageCalculationType(calculationType)) return 0;
	const { numerator, denominator } = dayPercentageParts(goals, calculationType);
	return legacyRound(finitePercentage(numerator, denominator));
}

// ---------------------------------------------------------------------------
// A small seeded generator, so a failure names a case that reproduces.
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const WEIGHTS = [0, 0.1, 0.5, 1, 1, 1, 1.5, 2, 3, 7.25, 1 / 3];
const MINIMUMS = [null, null, 0, 1, 60, 900, 1800, 3600, 5400, 7200, 28800];
const MAXIMUMS = [null, null, 0, 1, 60, 1800, 3600, 5400, 7200, 10800];
const DURATIONS = [0, 1, 59, 60, 61, 899, 900, 1799, 1800, 1801, 3599, 3600, 3601, 5400, 7200, 7201, 10801, 30000];

function pick<T>(random: () => number, values: readonly T[]): T {
	return values[Math.floor(random() * values.length)]!;
}

function randomGoals(random: () => number): GoalProgress[] {
	const count = Math.floor(random() * 7);
	return Array.from({ length: count }, () => ({
		weight: pick(random, WEIGHTS),
		min: pick(random, MINIMUMS),
		// Inverted ranges (min above max) are legal legacy rows; keep them in.
		max: pick(random, MAXIMUMS),
		duration: random() < 0.7 ? pick(random, DURATIONS) : Math.floor(random() * 40000),
	}));
}

const CALCULATION_TYPES = ["weight_per_goal", "weight_per_minute", undefined] as const;

describe("dayPercentageMath — the extraction changes no result", () => {
	it("matches the old calculateDayPercentageFromRange bit for bit over 20,000 goal sets", () => {
		const random = mulberry32(20261116);
		for (let caseIndex = 0; caseIndex < 20000; caseIndex++) {
			const goals = randomGoals(random);
			const calculationType = pick(random, CALCULATION_TYPES);
			const markIncompleteAsFail = random() < 0.5;

			const legacyStatuses: LegacyGoalStatus[] = goals.map((goal) => ({
				...goal,
				...legacyStatus(goal.duration, goal.min, goal.max, markIncompleteAsFail),
			}));

			const expected = legacyTotal(legacyStatuses, calculationType);
			const actual = newTotal(goals, calculationType);
			if (!Object.is(actual, expected)) {
				throw new Error(`case ${caseIndex}: ${JSON.stringify({ goals, calculationType })} → ${actual}, expected ${expected}`);
			}
		}
	});

	it("matches the old completion-series formula bit for bit over 20,000 goal sets", () => {
		const random = mulberry32(42);
		for (let caseIndex = 0; caseIndex < 20000; caseIndex++) {
			const goals = randomGoals(random);
			const calculationType = random() < 0.1 ? null : pick(random, ["weight_per_goal", "weight_per_minute"] as const);

			const expected = legacyCompletionAt(goals, calculationType);
			const actual = newCompletionAt(goals, calculationType);
			if (!Object.is(actual, expected)) {
				throw new Error(`case ${caseIndex}: ${JSON.stringify({ goals, calculationType })} → ${actual}, expected ${expected}`);
			}
		}
	});

	it("derives the same status as the old status block, fail aside", () => {
		const random = mulberry32(7);
		for (let caseIndex = 0; caseIndex < 5000; caseIndex++) {
			const min = pick(random, MINIMUMS);
			const max = pick(random, MAXIMUMS);
			const duration = pick(random, DURATIONS);
			expect(goalDayStatus(duration, min, max)).toBe(legacyStatus(duration, min, max, false).status);
		}
	});

	it("gives 0 where a denominator is zero, and scores per minute with no minimums per goal", () => {
		expect(newTotal([{ duration: 0, min: 60, max: null, weight: 0 }], "weight_per_goal")).toBe(0);
		expect(newTotal([{ duration: 120, min: null, max: 60, weight: 1 }], "weight_per_minute")).toBe(-100);
	});
});

describe("goalDayStatus", () => {
	it("is complete inside the range, either bound inclusive", () => {
		expect(goalDayStatus(60, 60, 120)).toBe("complete");
		expect(goalDayStatus(120, 60, 120)).toBe("complete");
		expect(goalDayStatus(0, null, null)).toBe("complete");
	});

	it("is over past the maximum and incomplete short of the minimum", () => {
		expect(goalDayStatus(121, 60, 120)).toBe("over");
		expect(goalDayStatus(59, 60, 120)).toBe("incomplete");
	});
});

describe("goalPercentageShare", () => {
	it("weight_per_goal: full weight complete, the fraction reached under, a negative overrun past the maximum", () => {
		expect(goalPercentageShare({ duration: 3600, min: 3600, max: null, weight: 2 }, "weight_per_goal")).toEqual({ numerator: 2, denominator: 2 });
		expect(goalPercentageShare({ duration: 900, min: 3600, max: null, weight: 2 }, "weight_per_goal")).toEqual({ numerator: 0.5, denominator: 2 });
		expect(goalPercentageShare({ duration: 4500, min: null, max: 3600, weight: 2 }, "weight_per_goal")).toEqual({ numerator: -0.5, denominator: 2 });
	});

	it("weight_per_goal: a zero maximum overrun and a zero minimum earn nothing rather than dividing by zero", () => {
		expect(goalPercentageShare({ duration: 60, min: null, max: 0, weight: 1 }, "weight_per_goal").numerator).toBe(0);
	});

	it("weight_per_minute: minimum × weight complete, minutes so far under, minus the overrun past the maximum", () => {
		expect(goalPercentageShare({ duration: 4000, min: 3600, max: 7200, weight: 2 }, "weight_per_minute")).toEqual({ numerator: 7200, denominator: 7200 });
		expect(goalPercentageShare({ duration: 1800, min: 3600, max: 7200, weight: 2 }, "weight_per_minute")).toEqual({ numerator: 3600, denominator: 7200 });
		expect(goalPercentageShare({ duration: 7500, min: 3600, max: 7200, weight: 2 }, "weight_per_minute")).toEqual({ numerator: -600, denominator: 7200 });
	});
});

describe("finiteDayPercentage", () => {
	it("is 0 with no goals, an unknown calculation type, or a zero denominator", () => {
		expect(finiteDayPercentage([], "weight_per_goal")).toBe(0);
		expect(finiteDayPercentage([{ duration: 60, min: 60, max: null, weight: 1 }], null)).toBe(0);
		expect(finiteDayPercentage([{ duration: 60, min: 60, max: null, weight: 0 }], "weight_per_goal")).toBe(0);
	});

	it("scores weight_per_minute per goal when no goal has a minimum to divide by", () => {
		expect(finiteDayPercentage([{ duration: 120, min: null, max: 60, weight: 1 }], "weight_per_minute")).toBe(-100);
		expect(finiteDayPercentage([{ duration: 30, min: 60, max: null, weight: 0 }, { duration: 60, min: null, max: null, weight: 1 }], "weight_per_minute")).toBe(100);
	});

	it("is numerator / denominator × 100 otherwise", () => {
		expect(finiteDayPercentage([
			{ duration: 3600, min: 3600, max: null, weight: 1 },
			{ duration: 900, min: 3600, max: null, weight: 1 },
		], "weight_per_goal")).toBe(62.5);
	});
});

describe("sumGoalDuration", () => {
	it("sums the entries of every goal bucket, ignoring other buckets and unbucketed entries", () => {
		const entries = [
			{ time_bucket_id: 1, start_time: 0, end_time: 100 },
			{ time_bucket_id: 2, start_time: 100, end_time: 130 },
			{ time_bucket_id: 3, start_time: 130, end_time: 1000 },
			{ time_bucket_id: null, start_time: 0, end_time: 5000 },
		];
		expect(sumGoalDuration([1, 2], entries)).toBe(130);
		expect(sumGoalDuration([], entries)).toBe(0);
	});
});
