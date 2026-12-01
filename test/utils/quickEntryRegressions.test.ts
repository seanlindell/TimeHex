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
	it.each([
		["WRK 1-2pm", "2026-11-16T13:00:00", "2026-11-16T14:00:00"],
		["WRK yesterday 9:30-10:30pm", "2026-11-15T21:30:00", "2026-11-15T22:30:00"],
		["WRK yesterday 1 - 3pm", "2026-11-15T13:00:00", "2026-11-15T15:00:00"],
		["WRK yesterday 3 pm-5 pm", "2026-11-15T15:00:00", "2026-11-15T17:00:00"],
		["WRK yesterday 3 pm - 5 pm", "2026-11-15T15:00:00", "2026-11-15T17:00:00"],
		["WRK yesterday 11am-1pm", "2026-11-15T11:00:00", "2026-11-15T13:00:00"],
	])("%s resolves to the expected clock times", (text, start, end) => {
		expect(parseQuickEntry(text, context)).toMatchObject({
			Ok: true,
			Intent: { Kind: "log", StartTime: seconds(start), EndTime: seconds(end) },
		});
	});

	it.each(["WRK yesterday 9-5", "WRK 11-1pm", "WRK 1-1pm", "WRK 13-2pm"])(
		"%s asks for explicit clock times",
		(text) => {
			expect(parseQuickEntry(text, context)).toMatchObject({
				Ok: false,
				Errors: [expect.stringContaining("Add am or pm")],
			});
		},
	);
});

describe("DASH-2: a clock time written with a space before am/pm", () => {
	it.each([
		["WRK 1h 3 pm", "2026-11-16T15:00:00", ""],
		["WRK 1h yesterday 3 PM review", "2026-11-15T15:00:00", "review"],
	])("%s starts at 15:00 and consumes the meridiem", (text, start, description) => {
		expect(parseQuickEntry(text, context)).toMatchObject({
			Ok: true,
			Intent: { Kind: "log", StartTime: seconds(start), Description: description },
		});
	});
});

describe("DASH-12: the switch preview names a sub-minute offset", () => {
	it.each([["0.01h", "36s"], ["0.03h", "1m 48s"], ["0.1h", "6m"]])(
		"previews a switch %s ago as %s ago",
		(duration, label) => {
			const result = parseQuickEntry(`WRK ${duration} ago`, { ...context, runningFlow: { StartTime: context.now - 3600 } });
			if (!result.Ok) throw new Error(result.Errors.join(" "));
			expect(describeIntent(result.Intent, zone)).toContain(`· ${label} ago.`);
		},
	);
});

