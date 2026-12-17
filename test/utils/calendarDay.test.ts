import { describe, it, expect } from "vitest";
import { calendarGoalMark, monthAveragePercentage } from "~~/app/utils/calendarDay";

/**
 * #290 (GOAL-7): the calendar treats today as still in progress, the way the
 * day page and the Goals widget do. A goal short of its minimum today is not
 * failed yet, and today's partial score stays out of the month's average
 * until the day closes.
 */
describe("calendarGoalMark", () => {
	const goal = (duration: number, min: number | null, max: number | null) => ({ duration, min, max });

	it("marks a closed day's goals met or missed", () => {
		expect(calendarGoalMark(goal(30, 60, null), false)).toBe("❌");
		expect(calendarGoalMark(goal(90, 60, 80), false)).toBe("❌");
		expect(calendarGoalMark(goal(60, 60, 80), false)).toBe("✅");
		expect(calendarGoalMark(goal(0, null, null), false)).toBe("✅");
	});

	it("shows today's goal short of its minimum as in progress, not missed", () => {
		expect(calendarGoalMark(goal(30, 60, null), true)).toBe("—");
	});

	it("still marks today's goal met, or over its maximum, which more time cannot undo", () => {
		expect(calendarGoalMark(goal(60, 60, null), true)).toBe("✅");
		expect(calendarGoalMark(goal(90, 60, 80), true)).toBe("❌");
	});
});

describe("monthAveragePercentage", () => {
	const day = (month: number, totalPercentage: number | null, isToday = false) => ({ month, isToday, dayRecord: { totalPercentage } });

	it("averages the month's scored days, leaving out other months and unscored days", () => {
		expect(monthAveragePercentage([day(11, 50), day(11, 100), day(11, null), day(10, 0), day(12, 0)], 11)).toBe(75);
	});

	it("leaves today's partial score out until the day closes", () => {
		expect(monthAveragePercentage([day(11, 50), day(11, 100), day(11, 10, true)], 11)).toBe(75);
	});

	it("has no average with no scored day yet, today aside", () => {
		expect(monthAveragePercentage([day(11, null), day(11, 40, true)], 11)).toBeNull();
		expect(monthAveragePercentage([{ month: 11, isToday: false, dayRecord: undefined }], 11)).toBeNull();
	});
});
