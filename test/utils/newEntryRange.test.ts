import { afterEach, describe, it, expect } from "vitest";
import { Settings } from "luxon";
import { describeEntryLength, newEntryRange, requestedDay } from "~/utils/newEntryRange";

const HOUR = 3600;
// A day as epoch seconds; only the differences matter.
const dayStart = 1_000_000;
const dayEnd = dayStart + 24 * HOUR;
const morning = dayStart + 9 * HOUR;
const at = (hour: number, minute = 0) => dayStart + hour * HOUR + minute * 60;
/** One entry, an hour long, ending at `end`. */
const ended = (end: number) => [{ startTime: end - HOUR, endTime: end }];

describe("newEntryRange", () => {
	describe("on the last day an entry may end on", () => {
		// Seven days ahead is 8:00 on this day: the 9:00 hour would be refused.
		const latestEnd = at(8, 0);
		const now = dayStart - 2 * HOUR;

		it("ends no later than the latest end an entry may have", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [], latestEnd })).toEqual({ startTime: at(7, 0), endTime: latestEnd });
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(7, 30)), latestEnd })).toEqual({ startTime: at(7, 30), endTime: latestEnd });
		});

		it("still opens at 9:00 on a day the latest end comes after", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [], latestEnd: at(12, 0) })).toEqual({ startTime: morning, endTime: morning + HOUR });
		});

		it("leaves a day wholly past the latest end as any other future day", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [], latestEnd: dayStart - HOUR })).toEqual({ startTime: morning, endTime: morning + HOUR });
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [], latestEnd: dayStart })).toEqual({ startTime: morning, endTime: morning + HOUR });
		});
	});

	describe("on a past day", () => {
		const now = dayEnd + 5 * HOUR;

		it("starts at 9:00 when the day has no entries", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [] })).toEqual({ startTime: morning, endTime: morning + HOUR });
		});

		it("follows the day's last entry for an hour", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(14, 30)) })).toEqual({ startTime: at(14, 30), endTime: at(15, 30) });
		});

		it("stops at midnight when the last entry ends late", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(23, 30)) })).toEqual({ startTime: at(23, 30), endTime: dayEnd });
		});

		it("takes the hour before the last entry when it runs into the next day", () => {
			const entries = [{ startTime: at(22), endTime: dayEnd + HOUR }];
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries })).toEqual({ startTime: at(21), endTime: at(22) });
		});

		it("ignores an entry that ended exactly at midnight, the previous day's", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(dayStart) })).toEqual({ startTime: morning, endTime: morning + HOUR });
		});

		it("never places an entry before dayStart if morning falls earlier", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning: dayStart - HOUR, now, entries: [] })).toEqual({ startTime: dayEnd - HOUR, endTime: dayEnd });
		});
	});

	describe("today", () => {
		it("takes the hour up to now when the day has no entries", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [] })).toEqual({ startTime: now - HOUR, endTime: now });
		});

		it("is today from midnight itself, with nothing yet to fill", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now: dayStart, entries: [] })).toEqual({ startTime: dayStart, endTime: dayStart });
		});

		it("never starts before midnight early in the day", () => {
			const now = at(0, 20);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [] })).toEqual({ startTime: dayStart, endTime: now });
		});

		it("follows the last entry, ending at now when the hour is not over", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(14, 40)) })).toEqual({ startTime: at(14, 40), endTime: now });
		});

		it("takes the hour before the last entry when it ends at now", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(now) })).toEqual({ startTime: at(13, 10), endTime: at(14, 10) });
		});

		it("overlaps only a day logged all the way up to now, with nothing free", () => {
			const now = at(15, 10);
			const entries = [{ startTime: dayStart, endTime: now }];
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries })).toEqual({ startTime: now - HOUR, endTime: now });
		});

		it("ignores an entry that ended before the day began", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(dayStart - HOUR) })).toEqual({ startTime: now - HOUR, endTime: now });
		});
	});

	describe("with a timer running", () => {
		it("ends where the timer started, today", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(9)), runningSince: at(9, 30) })).toEqual({ startTime: at(9), endTime: at(9, 30) });
		});

		it("takes the hour before the timer when today has no entries", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [], runningSince: at(11) })).toEqual({ startTime: at(10), endTime: at(11) });
		});

		it("takes the hour before the timer when the last entry runs past its start", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(12)), runningSince: at(11) })).toEqual({ startTime: at(10), endTime: at(11) });
		});

		it("ends where a timer started on a past day", () => {
			const now = dayEnd + 5 * HOUR;
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(21, 30)), runningSince: at(22) })).toEqual({ startTime: at(21, 30), endTime: at(22) });
		});

		it("keeps an empty past day's 9:00 hour clear of a timer that started before 10:00", () => {
			const now = dayEnd + 5 * HOUR;
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [], runningSince: at(9, 30) })).toEqual({ startTime: at(8, 30), endTime: at(9, 30) });
		});

		it("still starts an empty past day at 9:00 when the timer started later", () => {
			const now = dayEnd + 5 * HOUR;
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [], runningSince: at(22) })).toEqual({ startTime: morning, endTime: morning + HOUR });
		});

		it("after a switch, takes the free time before the last entry, not that entry's hour", () => {
			const now = at(15, 10);
			const entries = [{ startTime: at(10), endTime: at(11) }];
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries, runningSince: at(11) })).toEqual({ startTime: at(9), endTime: at(10) });
		});

		it("takes the latest gap between entries, from the entry before it", () => {
			const now = at(16);
			const entries = [{ startTime: at(9), endTime: at(10) }, { startTime: at(11), endTime: at(15) }];
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries, runningSince: at(15) })).toEqual({ startTime: at(10), endTime: at(11) });
		});

		it("fills a short gap only up to the next entry", () => {
			const now = at(16);
			const entries = [{ startTime: at(11), endTime: at(15) }, { startTime: at(9), endTime: at(10) }, { startTime: at(10, 30), endTime: at(12) }];
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries, runningSince: at(15) })).toEqual({ startTime: at(10), endTime: at(10, 30) });
		});

		it("leaves out a timer that started before the day", () => {
			const now = at(15, 10);
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(14, 40)), runningSince: dayStart - HOUR })).toEqual({ startTime: at(14, 40), endTime: now });
		});

		it("leaves out a timer on a later day", () => {
			const now = dayEnd + 5 * HOUR;
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(14, 30)), runningSince: dayEnd + HOUR })).toEqual({ startTime: at(14, 30), endTime: at(15, 30) });
		});
	});

	describe("on a future day", () => {
		const now = dayStart - 5 * HOUR;

		it("starts at 9:00 when the day has no entries", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: [] })).toEqual({ startTime: morning, endTime: morning + HOUR });
		});

		it("follows the day's last entry for an hour", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(10)) })).toEqual({ startTime: at(10), endTime: at(11) });
		});

		it("stops at midnight", () => {
			expect(newEntryRange({ dayStart, dayEnd, morning, now, entries: ended(at(23, 30)) })).toEqual({ startTime: at(23, 30), endTime: dayEnd });
		});
	});

	it("never ends before it starts, or after a timer that started during the day", () => {
		for (const now of [dayStart - 5 * HOUR, at(0), at(0, 1), at(9), at(23, 59), dayEnd, dayEnd + HOUR]) {
			for (const lastEntryEnd of [null, dayStart, at(0, 30), at(9), at(23, 59), dayEnd]) {
				const entries = lastEntryEnd == null ? [] : ended(lastEntryEnd);
				for (const runningSince of [null, dayStart - HOUR, at(0, 10), at(9, 30), at(23, 50), dayEnd + HOUR]) {
					const range = newEntryRange({ dayStart, dayEnd, morning, now, entries, runningSince });
					expect(range.endTime).toBeGreaterThanOrEqual(range.startTime);
					if (runningSince != null && runningSince > dayStart && runningSince < Math.min(dayEnd, now)) {
						expect(range.endTime).toBeLessThanOrEqual(runningSince);
					}
				}
			}
		}
	});
});

describe("requestedDay", () => {
	const deviceZone = Settings.defaultZone;
	afterEach(() => {
		Settings.defaultZone = deviceZone;
	});

	it("reads a yyyy-MM-dd date", () => {
		expect(requestedDay("2026-03-08")).toEqual({ year: 2026, month: 3, day: 8, iso: "2026-03-08" });
	});

	it("keeps a date the device's zone skipped", () => {
		// Samoa went from 29 to 31 December 2011.
		Settings.defaultZone = "Pacific/Apia";
		expect(requestedDay("2011-12-30")).toEqual({ year: 2011, month: 12, day: 30, iso: "2011-12-30" });
	});

	it("refuses anything that is not a whole date", () => {
		for (const value of [undefined, null, ["2026-03-08"], "2026-3-8", "2026-02-30", "2026-03-08T10:00", "tomorrow"]) {
			expect(requestedDay(value)).toBeNull();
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
