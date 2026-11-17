import { describe, it, expect } from "vitest";
import { describeEntryLength, newEntryRange } from "~/utils/newEntryRange";

const HOUR = 3600;
// A day as epoch seconds; only the differences matter.
const dayStart = 1_000_000;
const dayEnd = dayStart + 24 * HOUR;
const morning = dayStart + 9 * HOUR;
const at = (hour: number, minute = 0) => dayStart + hour * HOUR + minute * 60;

describe("newEntryRange", () => {
	describe("on a past day", () => {
		const now = dayEnd + 5 * HOUR;

		it("starts at 9:00 when the day has no entries", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: null })).toEqual({ startTime: morning, endTime: morning + HOUR });
		});

		it("follows the day's last entry for an hour", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: at(14, 30) })).toEqual({ startTime: at(14, 30), endTime: at(15, 30) });
		});

		it("stops at midnight when the last entry ends late", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: at(23, 30) })).toEqual({ startTime: at(23, 30), endTime: dayEnd });
		});

		it("takes the day's last hour when the last entry runs into the next day", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: dayEnd + HOUR })).toEqual({ startTime: dayEnd - HOUR, endTime: dayEnd });
		});
	});

	describe("today", () => {
		it("takes the hour up to now when the day has no entries", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: null })).toEqual({ startTime: now - HOUR, endTime: now });
		});

		it("never starts before midnight early in the day", () => {
			const now = at(0, 20);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: null })).toEqual({ startTime: dayStart, endTime: now });
		});

		it("follows the last entry, ending at now when the hour is not over", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: at(14, 40) })).toEqual({ startTime: at(14, 40), endTime: now });
		});

		it("takes the hour up to now when the last entry ends at now", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: now })).toEqual({ startTime: now - HOUR, endTime: now });
		});

		it("ignores an entry that ended before the day began", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd: dayStart - HOUR })).toEqual({ startTime: now - HOUR, endTime: now });
		});
	});

	it("starts a future day at 9:00", () => {
		expect(newEntryRange({ dayStart, dayEnd, morning, now: dayStart - 5 * HOUR, lastEntryEnd: null })).toEqual({ startTime: morning, endTime: morning + HOUR });
	});

	it("never ends before it starts", () => {
		for (const now of [at(0), at(0, 1), at(9), at(23, 59), dayEnd, dayEnd + HOUR]) {
			for (const lastEntryEnd of [null, dayStart, at(0, 30), at(9), at(23, 59), dayEnd]) {
				const range = newEntryRange({ dayStart, dayEnd, morning, now, lastEntryEnd });
				expect(range.endTime).toBeGreaterThanOrEqual(range.startTime);
			}
		}
	});
});

describe("describeEntryLength", () => {
	it("names hours and minutes", () => {
		expect(describeEntryLength(0, HOUR + 30 * 60)).toBe("1 h 30 min");
	});

	it("leaves out the parts that are zero", () => {
		expect(describeEntryLength(0, 45 * 60)).toBe("45 min");
		expect(describeEntryLength(0, 2 * HOUR + 5)).toBe("2 h 5 s");
	});

	it("says zero minutes for an empty range", () => {
		expect(describeEntryLength(100, 100)).toBe("0 min");
	});

	it("has nothing to say when the end is before the start", () => {
		expect(describeEntryLength(100, 50)).toBeNull();
	});
});
