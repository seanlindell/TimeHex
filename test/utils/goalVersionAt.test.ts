import { describe, expect, it } from "vitest";
import goalVersionAt, { GOAL_VERSION_GAP_SECONDS } from "~~/app/utils/server/goalVersionAt";
import type { GoalVersionPeriod } from "~~/shared/types/repository/GoalVersionPeriod";

const period = (goalId: number, start: number, end: number | null, code = "READ"): GoalVersionPeriod =>
	({ time_goal_id: goalId, start_time: start, end_time: end, code });

describe("goalVersionAt", () => {
	// One goal: versions 1 → 2 → 3, edited at 1000 and 2000.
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

	it("links a legacy edit whose new version started a second after the old one ended", () => {
		const legacy = [period(1, 0, 1000), period(2, 1000 + GOAL_VERSION_GAP_SECONDS, null)];

		expect(goalVersionAt(legacy, 2, 500)).toBe(1);
	});

	it("does not link goals further apart than an edit", () => {
		const separate = [period(1, 0, 1000), period(2, 1001 + GOAL_VERSION_GAP_SECONDS, null)];

		expect(goalVersionAt(separate, 2, 500)).toBeNull();
	});

	it("does not link a deleted goal to an unrelated one created at the same moment (review pass 1)", () => {
		// Goal A deleted at 1000; goal B, with its own code, created that second.
		const deleteThenCreate = [period(1, 0, 1000, "READ"), period(2, 1000, null, "GYM")];

		expect(goalVersionAt(deleteThenCreate, 2, 500)).toBeNull();
		expect(goalVersionAt(deleteThenCreate, 1, 500)).toBe(1);
	});

	it("never crosses into another goal that runs alongside", () => {
		const twoGoals = [...chain, period(10, 0, null, "GYM")];

		expect(goalVersionAt(twoGoals, 3, 500)).toBe(1);
		expect(goalVersionAt(twoGoals, 10, 500)).toBe(10);
		expect(goalVersionAt(twoGoals, 10, 1500)).toBe(10);
	});

	it("refuses to guess when two versions with the code end where another starts", () => {
		const ambiguous = [period(1, 0, 1000), period(2, 0, 1000), period(3, 1000, null)];

		expect(goalVersionAt(ambiguous, 3, 500)).toBeNull();
		expect(goalVersionAt(ambiguous, 1, 500)).toBe(1);
	});

	it("follows two edits made inside one second, skipping the version that was never active (review pass 1)", () => {
		const sameSecond = [period(1, 0, 1000), period(2, 1000, 1000), period(3, 1000, null)];

		expect(goalVersionAt(sameSecond, 3, 500)).toBe(1);
		expect(goalVersionAt(sameSecond, 1, 1500)).toBe(3);
	});

	it("keeps a version that was active at the instant, whatever its neighbours look like", () => {
		const crowded = [period(1, 0, 1000), period(2, 0, 1000), period(3, 1000, null)];

		expect(goalVersionAt(crowded, 2, 500)).toBe(2);
	});
});
