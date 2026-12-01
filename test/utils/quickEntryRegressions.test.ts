import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { parseQuickEntry } from "../../shared/utils/quickEntry/parseQuickEntry";
import { describeIntent } from "../../shared/utils/quickEntry/describeIntent";
import type { QuickEntryContext } from "../../shared/utils/quickEntry/types";

const zone = "America/New_York";
const seconds = (iso: string) => DateTime.fromISO(iso, { zone }).toSeconds();
const context: QuickEntryContext = {
	buckets: [
		{ Id: 1, Code: "WRK", Name: "Deep Work" },
		{ Id: 2, Code: "MTG", Name: "Meeting" },
	],
	tags: [{ Id: 10, Code: "FOC", Name: "Focus" }],
	zone,
	now: seconds("2026-11-16T18:00:00"),
};

describe("DASH-1: a range with the meridiem on its end only", () => {
	// "1-2pm" is how people write one o'clock to two in the afternoon. The
	// parser reads the bare "1" as 01:00 and logs a 13-hour entry.
	it.each([
		["WRK 1-2pm", "2026-11-16T13:00:00", "2026-11-16T14:00:00"],
		["WRK yesterday 9:30-10:30pm", "2026-11-15T21:30:00", "2026-11-15T22:30:00"],
		["WRK yesterday 1 - 3pm", "2026-11-15T13:00:00", "2026-11-15T15:00:00"],
	])("%s is not logged as a much longer entry starting in the morning", (text, start, end) => {
		const result = parseQuickEntry(text, context);
		// Either read as the afternoon range, or refused as ambiguous: never
		// silently logged from the small hours.
		if (result.Ok) {
			expect(result.Intent).toMatchObject({ Kind: "log", StartTime: seconds(start), EndTime: seconds(end) });
		} else {
			expect(result.Errors.join(" ")).toMatch(/ambiguous|am or pm/i);
		}
	});
});

describe("DASH-2: a clock time written with a space before am/pm", () => {
	// "3 pm" is read as 03:00 and "pm" becomes the entry's description.
	it.each(["WRK 1h 3 pm", "WRK 1h yesterday 3 PM review"])("%s does not log 03:00 with “pm” as the description", (text) => {
		const result = parseQuickEntry(text, context);
		if (result.Ok && result.Intent.Kind === "log") {
			const start = DateTime.fromSeconds(result.Intent.StartTime, { zone });
			expect(start.hour, describeIntent(result.Intent, zone)).toBe(15);
			expect(result.Intent.Description).not.toMatch(/^pm\b/i);
		}
	});
});

describe("DASH-12: the switch preview names a sub-minute offset", () => {
	it("“WRK 0.01h ago” does not preview as “0.6m ago”", () => {
		const result = parseQuickEntry("WRK 0.01h ago", { ...context, runningFlow: { StartTime: context.now - 3600 } });
		expect(result.Ok).toBe(true);
		if (!result.Ok) return;
		expect(describeIntent(result.Intent, zone)).not.toMatch(/\d\.\d+m ago/);
	});
});

