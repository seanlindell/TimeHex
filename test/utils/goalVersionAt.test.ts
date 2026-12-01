import { describe, expect, it } from "vitest";
import goalVersionAt, { GOAL_VERSION_GAP_SECONDS } from "~~/app/utils/server/goalVersionAt";
import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";

let nextId = 1;
const period = (goalId: number, start: number, end: number | null): GoalPeriod =>
	({ id: nextId++, time_goal_id: goalId, user_id: 7, start_time: start, end_time: end });

describe("goalVersionAt", () => {
	// Goal A: versions 1 → 2 → 3, edited at 1000 and 2000.
	const chain = [period(1, 0, 1000), period(2, 1000, 2000), period(3, 2000, null)];

	it("finds the version active at an instant from any version of the goal", () => {
		for (const from of [1, 2, 3]) {
			expect(goalVersionAt(chain, from, 500)).toBe(1);
			expect(goalVersionAt(chain, from, 1500)).toBe(2);
			expect(goalVersionAt(chain, from, 5000)).toBe(3);
		}
	});

	it("treats each version as active from its start up to, not including, its end", () => {
		expect(goalVersionAt(chain, 3, 999)).toBe(1);
		expect(goalVersionAt(chain, 3, 1000)).toBe(2);
	});

	it("returns null before the goal existed and after it was deleted", () => {
		const deleted = [period(1, 100, 1000), period(2, 1000, 2000)];

		expect(goalVersionAt(deleted, 2, 50)).toBeNull();
		expect(goalVersionAt(deleted, 1, 2000)).toBeNull();
	});

	it("returns null for a goal with no periods", () => {
		expect(goalVersionAt(chain, 99, 500)).toBeNull();
	});

	it("links a legacy edit whose new version started a moment after the old one ended", () => {
		const legacy = [period(1, 0, 1000), period(2, 1000 + GOAL_VERSION_GAP_SECONDS, null)];

		expect(goalVersionAt(legacy, 2, 500)).toBe(1);
	});

	it("does not link goals further apart than an edit", () => {
		const separate = [period(1, 0, 1000), period(2, 1001 + GOAL_VERSION_GAP_SECONDS, null)];

		expect(goalVersionAt(separate, 2, 500)).toBeNull();
	});

	it("never crosses into another goal that runs alongside", () => {
		const twoGoals = [...chain, period(10, 0, null)];

		expect(goalVersionAt(twoGoals, 3, 500)).toBe(1);
		expect(goalVersionAt(twoGoals, 10, 500)).toBe(10);
		expect(goalVersionAt(twoGoals, 10, 1500)).toBe(10);
	});

	it("does not guess when two goals end where another starts", () => {
		const ambiguous = [period(1, 0, 1000), period(2, 0, 1000), period(3, 1000, null)];

		expect(goalVersionAt(ambiguous, 3, 500)).toBeNull();
		expect(goalVersionAt(ambiguous, 1, 500)).toBe(1);
	});
});
