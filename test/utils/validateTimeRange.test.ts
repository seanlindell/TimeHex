import { describe, it, expect } from "vitest";
import { validateTimeRange, TIME_RANGE_ORDER_MESSAGE } from "~~/app/utils/validateTimeRange";

// 2026-11-10 09:00 and 10:00 UTC, as Unix seconds.
const NINE = 1_794_301_200;
const TEN = NINE + 3600;

const orderErrors = [
	{ name: "startTime", message: TIME_RANGE_ORDER_MESSAGE },
	{ name: "endTime", message: TIME_RANGE_ORDER_MESSAGE },
];

describe("validateTimeRange", () => {
	it("accepts a valid range", () => {
		expect(validateTimeRange({ startTime: NINE, endTime: TEN })).toEqual([]);
	});

	it("requires the start time", () => {
		expect(validateTimeRange({ endTime: TEN })).toEqual([{ name: "startTime", message: "Required" }]);
	});

	it("requires the end time", () => {
		expect(validateTimeRange({ startTime: NINE })).toEqual([{ name: "endTime", message: "Required" }]);
	});

	it("requires both times, and treats 0 as missing", () => {
		expect(validateTimeRange({ startTime: 0, endTime: 0 })).toEqual([
			{ name: "startTime", message: "Required" },
			{ name: "endTime", message: "Required" },
		]);
		expect(validateTimeRange({})).toHaveLength(2);
	});

	it("rejects an end before the start on both fields", () => {
		expect(validateTimeRange({ startTime: TEN, endTime: NINE })).toEqual(orderErrors);
	});

	it("accepts equal start and end times", () => {
		expect(validateTimeRange({ startTime: NINE, endTime: NINE })).toEqual([]);
	});

	it("accepts a range across midnight", () => {
		const beforeMidnight = 1_794_354_600; // 2026-11-10 23:50 UTC
		const afterMidnight = beforeMidnight + 20 * 60; // 2026-11-11 00:10 UTC
		expect(validateTimeRange({ startTime: beforeMidnight, endTime: afterMidnight })).toEqual([]);
	});

	describe("with the page's own required errors", () => {
		const bucket = { name: "bucket", message: "Required" };

		it("reports them after the time errors", () => {
			expect(validateTimeRange({ endTime: TEN }, [bucket])).toEqual([
				{ name: "startTime", message: "Required" },
				bucket,
			]);
		});

		it("skips the ordering check while one is present", () => {
			expect(validateTimeRange({ startTime: TEN, endTime: NINE }, [bucket])).toEqual([bucket]);
		});

		it("returns nothing when there are none and the range is valid", () => {
			expect(validateTimeRange({ startTime: NINE, endTime: TEN }, [])).toEqual([]);
		});
	});
});
