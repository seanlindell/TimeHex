import { describe, it, expect } from "vitest";
import resolveGoalRange from "~/utils/server/resolveGoalRange";
import { validateGoalRanges } from "~~/shared/utils/catalogValidation";

/**
 * Hackathon exploration (C10): a goal's per-day window is picked by array
 * position, and nothing guarantees the position. `validateGoalRanges` accepts
 * any order and any mix, and `getGoalsWithRelationsByIds` /
 * `getGoalRangesByGoalId` read the ranges without an ORDER BY.
 */

type Range = { id: number; time_goal_id: number; minimum: number | null; maximum: number | null; time_type: string };

function range(timeType: string, minimum: number | null, maximum: number | null = null): Range {
	return { id: 0, time_goal_id: 1, minimum, maximum, time_type: timeType };
}

const SATURDAY = 6;
const MONDAY = 1;
const SUNDAY = 7;

describe("C10: resolveGoalRange depends on the order the ranges come back in", () => {
	it("accepts a weekends-first goal through validation", () => {
		const { ranges } = validateGoalRanges([
			{ TimeType: "weekends", Minimum: 0, Maximum: null },
			{ TimeType: "weekdays", Minimum: 4 * 3600, Maximum: null },
		]);
		expect(ranges).not.toBeNull();
	});

	it("applies the weekend window on a Saturday whatever order the rows are in", () => {
		const weekendsFirst = { timeGoalRanges: [range("weekends", 0), range("weekdays", 4 * 3600)] } as never;

		// Expected: Saturday → weekends window (min 0). Actual: min 14400.
		expect(resolveGoalRange(weekendsFirst, SATURDAY).minimum).toBe(0);
		// Expected: Monday → weekdays window (min 14400). Actual: min 0.
		expect(resolveGoalRange(weekendsFirst, MONDAY).minimum).toBe(4 * 3600);
	});

	it("applies Sunday's window on a Sunday when the week is posted Sunday-first", () => {
		const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
		const sundayFirst = { timeGoalRanges: days.map((day, index) => range(day, index * 600)) } as never;

		// Sunday's minimum is 0 (index 0). Actual: 3600, Saturday's.
		expect(resolveGoalRange(sundayFirst, SUNDAY).minimum).toBe(0);
	});

	it("gives a weekdays-only goal no weekend window rather than none at all", () => {
		// Validation accepts a single weekdays range; on a weekend ranges[1] is
		// undefined, so the goal silently has no bounds and always reads complete.
		const weekdaysOnly = { timeGoalRanges: [range("weekdays", 3600)] } as never;
		expect(validateGoalRanges([{ TimeType: "weekdays", Minimum: 3600, Maximum: null }]).ranges).not.toBeNull();
		expect(resolveGoalRange(weekdaysOnly, SATURDAY)).toEqual({ minimum: null, maximum: null });
	});
});
