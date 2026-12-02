import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";

const seconds = (value: string) => DateTime.fromISO(value, { zone: "utc" }).toSeconds();

describe("reporting day boundaries", () => {
	it("TZ-1: entering a zone after its clock rolled behind midnight waits for the second midnight", () => {
		const changedAt = seconds("2009-11-01T03:30Z");
		const timeline = new TimezoneTimeline([
			{ ChangedAt: 0, Zone: "America/Los_Angeles" },
			{ ChangedAt: changedAt, Zone: "America/Goose_Bay" },
		], "America/Goose_Bay");

		// Goose Bay first reached Nov 1 at 03:00Z and rolled back into Oct 31 at 03:01Z.
		// The account was still in Los Angeles for both of those instants.
		expect(DateTime.fromSeconds(changedAt, { zone: timeline.zoneAt(changedAt) }).toISODate()).toBe("2009-10-31");
		expect(timeline.dateAt(changedAt)).toBe("2009-10-31");
		expect(timeline.boundary("2009-11-01")).toBe(seconds("2009-11-01T04:00Z"));
	});
});
