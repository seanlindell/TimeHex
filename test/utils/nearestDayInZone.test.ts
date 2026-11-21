import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import nearestDayInZone, { zoneHasDay } from "~~/app/utils/nearestDayInZone";

/** A calendar date, as the day summary builds it. */
function day(iso: string): DateTime {
	return DateTime.fromISO(iso, { zone: "utc" });
}

describe("nearestDayInZone", () => {
	it("steps over a date the zone skipped, in the direction of travel", () => {
		// Samoa crossed the date line: December 29, 2011 was followed by the 31st.
		expect(nearestDayInZone(day("2011-12-30"), 1, "Pacific/Apia").toISODate()).toBe("2011-12-31");
		expect(nearestDayInZone(day("2011-12-30"), -1, "Pacific/Apia").toISODate()).toBe("2011-12-29");
		// Kwajalein crossed it the other way in 1993.
		expect(nearestDayInZone(day("1993-08-21"), 1, "Pacific/Kwajalein").toISODate()).toBe("1993-08-22");
	});

	it("keeps a date the zone has", () => {
		expect(nearestDayInZone(day("2011-12-29"), 1, "Pacific/Apia").toISODate()).toBe("2011-12-29");
		expect(nearestDayInZone(day("2011-12-31"), -1, "Pacific/Apia").toISODate()).toBe("2011-12-31");
		// The date Apia skipped is an ordinary one elsewhere.
		expect(nearestDayInZone(day("2011-12-30"), 1, "America/New_York").toISODate()).toBe("2011-12-30");
	});

	it("keeps a date whose midnight a clock change skipped", () => {
		// Chile and Cuba moved their clocks forward at midnight: the day began at 01:00.
		expect(zoneHasDay(day("2022-09-11"), "America/Santiago")).toBe(true);
		expect(zoneHasDay(day("2012-04-01"), "America/Havana")).toBe(true);
	});

	it("changes nothing when the zone is unknown", () => {
		expect(nearestDayInZone(day("2011-12-30"), 1, null).toISODate()).toBe("2011-12-30");
		expect(nearestDayInZone(day("2011-12-30"), 1, "Not/AZone").toISODate()).toBe("2011-12-30");
	});
});
