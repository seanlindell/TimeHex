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
		["WRK 1:30 pm - 2:30 pm", "2026-11-16T13:30:00", "2026-11-16T14:30:00"],
		["WRK 1:30 pm-2:30 pm", "2026-11-16T13:30:00", "2026-11-16T14:30:00"],
		["WRK yesterday 11am-1pm", "2026-11-15T11:00:00", "2026-11-15T13:00:00"],
		["WRK yesterday 1pm-2", "2026-11-15T13:00:00", "2026-11-15T14:00:00"],
		["WRK yesterday 3 pm - 5", "2026-11-15T15:00:00", "2026-11-15T17:00:00"],
		["WRK yesterday noon-2", "2026-11-15T12:00:00", "2026-11-15T14:00:00"],
		["WRK yesterday noon-12:30", "2026-11-15T12:00:00", "2026-11-15T12:30:00"],
		["WRK yesterday noon-15:00", "2026-11-15T12:00:00", "2026-11-15T15:00:00"],
		["WRK yesterday noon-13", "2026-11-15T12:00:00", "2026-11-15T13:00:00"],
		["WRK yesterday 9-noon", "2026-11-15T09:00:00", "2026-11-15T12:00:00"],
		["WRK yesterday 10:30-noon", "2026-11-15T10:30:00", "2026-11-15T12:00:00"],
		["WRK yesterday 00:30-noon", "2026-11-15T00:30:00", "2026-11-15T12:00:00"],
		["WRK yesterday 12am-12:30", "2026-11-15T00:00:00", "2026-11-15T00:30:00"],
		["WRK 2026-11-01 12:30-11:30am", "2026-11-01T00:30:00", "2026-11-01T11:30:00"],
	])("%s resolves to the expected clock times", (text, start, end) => {
		expect(parseQuickEntry(text, context)).toMatchObject({
			Ok: true,
			Intent: { Kind: "log", StartTime: seconds(start), EndTime: seconds(end) },
		});
	});

	it.each([
		"WRK yesterday 9-5",
		"WRK yesterday 9:30-5:30",
		"WRK yesterday 9am-5",
		"WRK yesterday 11pm-1",
		"WRK 11-1pm",
		"WRK 1-1pm",
		"WRK 13-2pm",
		"WRK 1pm-14",
		"WRK yesterday 12:30-noon",
		"WRK yesterday noon-12",
	])(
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
		["WRK 1:30 3 pm review", "2026-11-16T15:00:00", "review"],
		["WRK yesterday 09:00-10:00 PM review", "2026-11-15T21:00:00", "review"],
		["WRK 1h yesterday 3 PM review", "2026-11-15T15:00:00", "review"],
		["WRK 1h 3 pm-review", "2026-11-16T03:00:00", "pm-review"],
	])("%s separates the time and description", (text, start, description) => {
		expect(parseQuickEntry(text, context)).toMatchObject({
			Ok: true,
			Intent: { Kind: "log", StartTime: seconds(start), Description: description },
		});
	});

	it.each([
		["WRK 1:30 PM sync", 90, "PM sync"],
		["WRK 10:00 am sync", 600, "am sync"],
		["WRK 1:30 pm", 90, "pm"],
		["WRK #FOC 1:30 pm - review", 90, "pm - review"],
	])("preserves the note after a leading duration in %s", (text, minutes, description) => {
		expect(parseQuickEntry(text, context)).toMatchObject({
			Ok: true,
			Intent: { Kind: "log", StartTime: context.now - minutes * 60, EndTime: context.now, Description: description },
		});
	});

	it.each([
		["WRK yesterday 09:00-17:00 PM sync", "PM sync"],
		["WRK yesterday 14:00 - 15:00 PM review", "PM review"],
		["WRK yesterday 23:00-00:30 am testing", "am testing"],
		["WRK 1h 15:00 PM review", "PM review"],
		["WRK 1h 00:30 am testing", "am testing"],
		["WRK 25:00 PM sync", "PM sync"],
	])("preserves a description after a 24-hour time or duration in %s", (text, description) => {
		expect(parseQuickEntry(text, context)).toMatchObject({
			Ok: true,
			Intent: { Kind: "log", Description: description },
		});
	});

	it.each([
		["WRK 30m I am working on docs", "I am working on docs"],
		["WRK 30m sync with PM", "sync with PM"],
		["WRK 30m step-1 pm", "step-1 pm"],
		["start WRK I am debugging", "I am debugging"],
	])("preserves ordinary descriptions in %s", (text, description) => {
		expect(parseQuickEntry(text, context)).toMatchObject({
			Ok: true,
			Intent: { Description: description },
		});
	});
});

describe("DASH-12: the switch preview names a sub-minute offset", () => {
	it.each([["0.01h", "36s"], ["0.03h", "1m 48s"], ["0.1h", "6m"]])(
		"previews a switch %s ago as %s ago",
		(duration, label) => {
			const result = parseQuickEntry(`WRK ${duration} ago`, { ...context, runningFlow: { StartTime: context.now - 3600 } });
			if (!result.Ok) throw new Error(result.Errors.join(" "));
			expect(describeIntent(result.Intent, zone, context.now)).toContain(`· ${label} ago.`);
		},
	);
});

it("describes a stop relative to the supplied clock across midnight", () => {
	const stop = { Kind: "stop", ExpectedStartTime: seconds("2026-11-16T23:45:00") } as const;
	expect(describeIntent(stop, zone, seconds("2026-11-16T23:55:00")))
		.toContain("started 23:45");
	expect(describeIntent(stop, zone, seconds("2026-11-17T00:05:00")))
		.toContain("started Mon 16 Nov 23:45");
});
