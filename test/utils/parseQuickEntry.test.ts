import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { parseQuickEntry } from "../../shared/utils/quickEntry/parseQuickEntry";
import { describeIntent } from "../../shared/utils/quickEntry/describeIntent";
import type {
	QuickEntryContext,
	QuickIntent,
} from "../../shared/utils/quickEntry/types";

const zone = "America/New_York";
const seconds = (iso: string) => DateTime.fromISO(iso, { zone }).toSeconds();
const context: QuickEntryContext = {
	buckets: [
		{ Id: 1, Code: "WRK", Name: "Deep Work" },
		{ Id: 2, Code: "MTG", Name: "Meeting" },
		{ Id: 3, Code: "OLD", Name: "Deleted", Deleted: true },
	],
	tags: [
		{ Id: 10, Code: "FOC", Name: "Focus" },
		{ Id: 11, Code: "CALL", Name: "Phone" },
	],
	zone,
	now: seconds("2026-11-16T18:00:00"),
};
function intent(
	text: string,
	overrides: Partial<QuickEntryContext> = {},
): QuickIntent {
	const result = parseQuickEntry(text, { ...context, ...overrides });
	expect(result, text).toMatchObject({ Ok: true });
	if (!result.Ok) throw new Error(result.Errors.join(" "));
	return result.Intent;
}
function error(
	text: string,
	message: string,
	overrides: Partial<QuickEntryContext> = {},
) {
	const result = parseQuickEntry(text, { ...context, ...overrides });
	expect(result, text).toMatchObject({
		Ok: false,
		Errors: [expect.stringContaining(message)],
	});
}

describe("quick entry grammar", () => {
	it.each([
		["2h", 7200],
		["90m", 5400],
		["1h30m", 5400],
		["1.5h", 5400],
		["1:30", 5400],
		["1H30M", 5400],
		["0.25h", 900],
	])(
		"%s ends now with an elapsed duration of %i seconds",
		(value, duration) => {
			expect(intent(`WRK ${value}`)).toMatchObject({
				Kind: "log",
				StartTime: context.now - duration,
				EndTime: context.now,
			});
		},
	);
	it.each([
		["9", 9, 0],
		["9am", 9, 0],
		["9:30", 9, 30],
		["15:30", 15, 30],
		["3pm", 15, 0],
		["noon", 12, 0],
		["12am", 0, 0],
		["12pm", 12, 0],
		["9:30PM", 21, 30],
	])("clock %s", (value, hour, minute) => {
		const result = intent(`log wrk 30m yesterday at ${value}`);
		expect(result).toMatchObject({
			Kind: "log",
			StartTime: seconds(
				`2026-11-15T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`,
			),
		});
	});
	it.each([
		"WRK 2h yesterday 3pm #FOC note text",
		"wrk 2h yesterday from 3pm #focus note text",
		'"deep work" 2h yesterday 3pm #foc note text',
		"Deep Work 2h yesterday 3pm #FOC note text",
	])("resolves codes and names: %s", (text) => {
		expect(intent(text)).toMatchObject({
			Kind: "log",
			BucketId: 1,
			TagIds: [10],
			Description: "note text",
			StartTime: seconds("2026-11-15T15:00:00"),
			EndTime: seconds("2026-11-15T17:00:00"),
		});
	});
	it.each(["WRK yesterday 23:00-01:00", "WRK yesterday 23:00 - 01:00"])(
		"crosses midnight: %s",
		(text) => {
			const result = intent(text);
			expect(result).toMatchObject({
				Kind: "log",
				StartTime: seconds("2026-11-15T23:00:00"),
				EndTime: seconds("2026-11-16T01:00:00"),
			});
			expect(describeIntent(result, zone)).toContain("crosses midnight");
		},
	);
	it("accepts a spaced range beginning with a colon time", () => {
		expect(intent("WRK yesterday 09:30 - 10:30")).toMatchObject({
			Kind: "log",
			StartTime: seconds("2026-11-15T09:30:00"),
			EndTime: seconds("2026-11-15T10:30:00"),
		});
	});
	it("duration-only entries can cross midnight", () => {
		const now = seconds("2026-11-16T00:30:00");
		expect(intent("WRK 2h", { now })).toMatchObject({
			Kind: "log",
			StartTime: seconds("2026-11-15T22:30:00"),
			EndTime: now,
		});
	});
	it("yesterday is the account calendar day near local midnight", () => {
		expect(
			intent("WRK 1h yesterday 9am", { now: seconds("2026-11-16T00:30:00") }),
		).toMatchObject({ StartTime: seconds("2026-11-15T09:00:00") });
	});
	it("same weekday means last week, excluding today", () => {
		expect(intent("WRK 1h mon 9am")).toMatchObject({
			StartTime: seconds("2026-11-09T09:00:00"),
		});
	});
	it.each(["yesterday", "sunday", "sun", "2026-11-15"])(
		"calendar day %s",
		(day) => {
			expect(intent(`WRK 1h ${day} 9am`)).toMatchObject({
				StartTime: seconds("2026-11-15T09:00:00"),
			});
		},
	);
	it("today can anchor a past time", () => {
		expect(intent("WRK 1h today 9am")).toMatchObject({
			StartTime: seconds("2026-11-16T09:00:00"),
		});
	});
	it("preserves quoted hashes, repeated spaces and verbatim description", () => {
		expect(
			intent('WRK 30m #FOC fix  "#literal WRK 2pm" then #CALL rest'),
		).toMatchObject({
			Description: 'fix  "#literal WRK 2pm" then  rest',
			TagIds: [10, 11],
		});
	});
	it("deduplicates tags", () =>
		expect(intent("WRK #FOC #foc")).toMatchObject({ TagIds: [10] }));
	it.each(["WRK", "start WRK", "START wrk", "Meeting"])("starts: %s", (text) =>
		expect(intent(text)).toMatchObject({ Kind: "start" }),
	);
	it.each(["WRK", "start WRK", "switch WRK #CALL"])(
		"switches when running: %s",
		(text) => {
			expect(
				intent(text, { runningFlow: { StartTime: context.now - 3600 } }),
			).toMatchObject({ Kind: "switch", SplitTimeAgo: 0 });
		},
	);
	it.each(["MTG 10m ago", "switch MTG 10m ago", "start MTG 10m ago"])(
		"backdated switch: %s",
		(text) =>
			expect(
				intent(text, { runningFlow: { StartTime: context.now - 3600 } }),
			).toMatchObject({ Kind: "switch", BucketId: 2, SplitTimeAgo: 600 }),
	);
	it.each(["stop", "STOP", " Stop "])("stops: %s", (text) =>
		expect(intent(text)).toEqual({ Kind: "stop" }),
	);
	it.each([
		["go month", "/monthreport"],
		["goals", "/goals"],
		["day summary", "/day/2026-11-16"],
		["Settings", "/settings"],
		["entry query", "/entryquery"],
		["go api", "/apidocumentation"],
	])("navigates: %s", (text, Path) =>
		expect(intent(text)).toMatchObject({ Kind: "navigate", Path }),
	);
	it("bare page names yield to bucket names, go explicitly navigates", () => {
		const buckets = [{ Id: 4, Code: "GOL", Name: "Goals" }];
		expect(intent("goals", { buckets })).toMatchObject({
			Kind: "start",
			BucketId: 4,
		});
		expect(intent("go goals", { buckets })).toMatchObject({ Kind: "navigate" });
	});
	it.each([
		["", "Type a bucket"],
		["start", "Choose a bucket"],
		["stop WRK", "on its own"],
		["WRK 2h tomorrow", "Unexpected"],
		["WRK 2h yesterday", "Add a start time"],
		["WRK 2h at", "Add a start time"],
		["WRK MTG", "second bucket"],
		["WRK #unknown", "Unknown tag"],
		["OLD", "Unknown bucket"],
		["WRK 0m", "positive duration"],
		["WRK 1:99", "Duration minutes"],
		["WRK -1h", "Unexpected"],
		["WRK 2h today 11pm", "future"],
		["WRK 1h 2026-02-30 9am", "Invalid calendar"],
		["WRK yesterday 9am-9am", "positive duration"],
		["WRK 1h yesterday 25:00", "Invalid clock"],
		["WRK 1h yesterday 13pm", "Invalid clock"],
		["WRK 1h yesterday 9:99", "Invalid clock"],
		["WRK 1h yesterday 3pm 4pm", "Unexpected"],
		["WRK yesterday", "Specify a duration"],
		["log WRK", "Specify a duration"],
		["switch WRK", "Nothing is running"],
		["MTG 10m ago", "Nothing is running"],
		["start WRK 30m", "For a timer"],
		['WRK "unclosed', "Close the quoted"],
		["WRK 1h today 9am-10am", "Unknown time"],
	])("rejects %s", (text, message) => error(text, message));
	it("rejects backdating before the running flow", () =>
		error("MTG 10m ago", "after the running", {
			runningFlow: { StartTime: context.now - 600 },
		}));
	it("rejects log ago even if running", () =>
		error("log WRK 10m ago", "switches a running", {
			runningFlow: { StartTime: 0 },
		}));
	it("suggests a nearby bucket", () => {
		expect(parseQuickEntry("WRX", context)).toMatchObject({
			Ok: false,
			Suggestions: ["WRK (Deep Work)", "MTG (Meeting)"],
		});
	});
	it("rejects duplicate bucket codes, but a unique full name resolves", () => {
		const buckets = [
			...context.buckets,
			{ Id: 4, Code: "wrk", Name: "Other Work" },
		];
		error("WRK", "Ambiguous bucket", { buckets });
		expect(intent('"Other Work"', { buckets })).toMatchObject({ BucketId: 4 });
	});
	it("rejects conflicting name prefixes unless quoted", () => {
		const buckets = [...context.buckets, { Id: 4, Code: "DEEP", Name: "Deep" }];
		error("Deep Work", "ambiguous prefix", { buckets });
		expect(intent('"Deep Work"', { buckets })).toMatchObject({ BucketId: 1 });
	});
	it("rejects ambiguous tag codes", () =>
		error("WRK #FOC", "Ambiguous tag", {
			tags: [...context.tags, { Id: 12, Code: "foc", Name: "Other" }],
		}));
	it("a hyphenated timer description is not a clock range", () => {
		expect(intent("WRK bug-fix")).toMatchObject({
			Kind: "start",
			Description: "bug-fix",
		});
		expect(intent("WRK fix - bug")).toMatchObject({
			Kind: "start",
			Description: "fix - bug",
		});
	});

	it("quoted clock-like descriptions remain literal", () => {
		expect(intent('WRK "9am" - "10am"')).toMatchObject({
			Kind: "start",
			Description: '"9am" - "10am"',
		});
	});

	it.each(['"ago"', '"at"', '"from"'])(
		"quoted %s after a duration is description text",
		(word) => {
			expect(
				intent(`WRK 30m ${word} note`, {
					runningFlow: { StartTime: context.now - 3600 },
				}),
			).toMatchObject({
				Kind: "log",
				StartTime: context.now - 1800,
				EndTime: context.now,
				Description: `${word} note`,
			});
		},
	);

	it("rejects out-of-range elapsed durations", () =>
		error("WRK 99999999999h", "supported date range"));
	it("rejects a missing current instant", () =>
		error("WRK", "current time", { now: NaN }));
	it("shows sub-minute seconds in the preview", () =>
		expect(describeIntent(intent("WRK 0.01h"), zone)).toContain("0h 00m 36s"));

	it("never silently falls back to the browser timezone", () =>
		error("WRK 1h", "timezone", { zone: "invalid/zone" }));
});

describe("DST", () => {
	it.each(["WRK 30m 2026-03-08 02:30", "WRK 2026-03-08 01:30-02:30"])(
		"rejects nonexistent clocks: %s",
		(text) => error(text, "does not exist"),
	);
	it.each(["WRK 30m 2026-11-01 01:30", "WRK 2026-11-01 01:30-03:30"])(
		"rejects repeated clocks: %s",
		(text) => error(text, "occurs twice"),
	);
	it.each([
		["2026-03-08", 7200],
		["2026-11-01", 14400],
	])("range uses actual elapsed seconds on %s", (day, elapsed) => {
		const result = intent(`WRK ${day} 00:30-03:30`);
		if (result.Kind !== "log") throw new Error("Expected log");
		expect(result.EndTime - result.StartTime).toBe(elapsed);
	});
	it("duration across spring forward means elapsed time", () => {
		expect(intent("WRK 2h 2026-03-08 01:30")).toMatchObject({
			StartTime: seconds("2026-03-08T01:30:00"),
			EndTime: seconds("2026-03-08T04:30:00"),
		});
	});
	it("duration-only across fall back means elapsed time", () => {
		const now = seconds("2026-11-01T02:30:00");
		expect(intent("WRK 3h", { now })).toMatchObject({
			StartTime: seconds("2026-11-01T00:30:00"),
			EndTime: now,
		});
	});
	it("crossing midnight on a DST boundary advances a calendar day", () => {
		const result = intent("WRK 2026-03-07 23:00-04:00");
		expect(result).toMatchObject({
			StartTime: seconds("2026-03-07T23:00:00"),
			EndTime: seconds("2026-03-08T04:00:00"),
		});
	});
});
