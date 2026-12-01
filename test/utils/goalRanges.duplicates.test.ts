import { describe, it, expect } from "vitest";
import { validateGoalRanges } from "~~/shared/utils/catalogValidation";
import resolveGoalRange from "~~/app/utils/server/resolveGoalRange";

/**
 * Bug hunt 2026-11-30 (TST-5): `validateGoalRanges` accepts two ranges for the
 * same day type. `resolveGoalRange` then takes whichever the database
 * returned first, and `GoalRepository` loads ranges with no ORDER BY, so the
 * goal a day is held to is not defined. The web form never sends duplicates;
 * an API client can (`POST /api/goal/create`, `/api/goal/edit`).
 *
 * Expected: a second range for a day type is refused. Fails on the base commit.
 */
describe("goal ranges with a repeated day type (TST-5)", () => {
	it("refuses two all_days ranges", () => {
		const result = validateGoalRanges([
			{ Minimum: 3600, Maximum: null, TimeType: "all_days" },
			{ Minimum: 4 * 3600, Maximum: null, TimeType: "all_days" },
		]);

		expect(result.ranges).toBeNull();
	});

	it("refuses two monday ranges", () => {
		const result = validateGoalRanges([
			{ Minimum: 0, Maximum: 3600, TimeType: "monday" },
			{ Minimum: 7200, Maximum: null, TimeType: "monday" },
		]);

		expect(result.ranges).toBeNull();
	});

	it("(why it matters) the range a day is held to follows row order", () => {
		const a = { id: 1, time_goal_id: 1, minimum: 3600, maximum: null, time_type: "all_days" as const };
		const b = { id: 2, time_goal_id: 1, minimum: 4 * 3600, maximum: null, time_type: "all_days" as const };

		expect(resolveGoalRange({ timeGoalRanges: [a, b] }, 3).minimum).toBe(3600);
		expect(resolveGoalRange({ timeGoalRanges: [b, a] }, 3).minimum).toBe(4 * 3600);
	});
});
