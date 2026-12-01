import { DateTime } from "luxon";
import { EARLIEST_ENTRY_TIME, MAX_ENTRY_DURATION_SECONDS } from "../entryBounds";
import type {
	QuickCatalogItem,
	QuickEntryContext,
	QuickEntryResult,
	QuickIntent,
} from "./types";

type Token = {
	value: string;
	raw: string;
	quoted: boolean;
	start: number;
	end: number;
};
class ParseError extends Error {
	constructor(
		message: string,
		readonly suggestions: string[] = [],
	) {
		super(message);
	}
}
function fail(message: string): never {
	throw new ParseError(message);
}

function tokenize(text: string): Token[] {
	const tokens: Token[] = [];
	const pattern = /"[^"]*"|'[^']*'|[^\s]+/g;
	for (const match of text.matchAll(pattern)) {
		const raw = match[0];
		const quoted = raw.startsWith('"') || raw.startsWith("'");
		if (quoted && (raw.length < 2 || raw.at(-1) !== raw[0]))
			fail("Close the quoted name or description.");
		tokens.push({
			value: quoted ? raw.slice(1, -1) : raw,
			raw,
			quoted,
			start: match.index,
			end: match.index + raw.length,
		});
	}
	return tokens;
}
const lower = (value: string) => value.toLocaleLowerCase("en-US");

/**
 * The longest entry Quick entry logs and the earliest start it accepts: the
 * entry API's own bounds (`entryBounds.ts`), checked here so the refusal reads
 * in Quick entry's terms. Luxon accepts years PostgreSQL's `date` does not,
 * such as year zero. Quick entry refuses any end in the future, so the API's
 * seven days ahead never comes up.
 */
export const QUICK_MAX_ENTRY_SECONDS = MAX_ENTRY_DURATION_SECONDS;
export const QUICK_EARLIEST_ENTRY_TIME = EARLIEST_ENTRY_TIME;
/** Entry and timer descriptions are `varchar(255)`, which counts characters. */
export const QUICK_MAX_DESCRIPTION_LENGTH = 255;
/** Clock components are parsed after resolving the bucket name. */
const clockRangePattern = /^(\d{1,2}(?::\d{2})?(?:am|pm)?|noon)\s*-\s*(\d{1,2}(?::\d{2})?(?:am|pm)?|noon)(?=\s|$)/i;
const shortClock = /^(?:0?[1-9]|1[0-2])(?::\d{2})?$/;
const clockBeforeMeridiem = /^(?:(?:\d{1,2}(?::\d{2})?(?:am|pm)?|noon)?-)?(?:0?[1-9]|1[0-2])(?::\d{2})?$/i;
const spacedMeridiem = /^(?:am|pm)(?:-(?:\d{1,2}(?::\d{2})?(?:am|pm)?|noon)?)?$/i;
const colonDuration = /^\d+:\d{2}$/;
const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
function isDay(value: string): boolean {
	return /^(today|yesterday|mon(day)?|tue(sday)?|wed(nesday)?|thu(rsday)?|fri(day)?|sat(urday)?|sun(day)?|\d{4}-\d{2}-\d{2})$/i.test(
		value,
	);
}
function duration(value: string): number | null {
	let seconds: number;
	if (colonDuration.test(value)) {
		const [h, m] = value.split(":").map(Number) as [number, number];
		if (m > 59) fail("Duration minutes must be between 00 and 59.");
		seconds = h * 3600 + m * 60;
	} else if (/^(?:(?:\d+(?:\.\d+)?|\.\d+)h(?:\d+m)?|\d+m)$/i.test(value)) {
		// `.5h` is half an hour, like `0.5h`.
		const match = /^(?:(\d*)(?:\.(\d+))?h)?(?:(\d+)m)?$/i.exec(value)!;
		// Decimal hours in integers: 0.07 * 3600 is 252.00000000000003 in
		// floating point, which would read as a fraction of a second.
		const fraction = match[2] ?? "";
		const scale = 10 ** fraction.length;
		const hourSeconds = (Number(match[1] ?? 0) * scale + Number(fraction || 0)) * 3600;
		if (hourSeconds % scale !== 0)
			fail("Use a positive duration in whole seconds, such as 30m or 1h30m.");
		seconds = hourSeconds / scale + Number(match[3] ?? 0) * 60;
	} else return null;
	if (!Number.isSafeInteger(seconds) || seconds <= 0)
		fail("Use a positive duration in whole seconds, such as 30m or 1h30m.");
	return seconds;
}
function clock(value: string): { hour: number; minute: number } {
	if (lower(value) === "noon") return { hour: 12, minute: 0 };
	const match = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/i.exec(value);
	if (!match) return fail(`Unknown time “${value}”. Use 9am, 15:30 or noon.`);
	let hour = Number(match[1]);
	const minute = Number(match[2] ?? 0);
	if (minute > 59 || (match[3] ? hour < 1 || hour > 12 : hour > 23))
		fail(`Invalid clock time “${value}”.`);
	if (match[3]) hour = (hour % 12) + (lower(match[3]) === "pm" ? 12 : 0);
	return { hour, minute };
}
/** Join “3 pm” and the clock pieces in “3 pm-5 pm”. Keep source offsets for notes. */
function joinMeridiems(tokens: readonly Token[]): Token[] {
	const isContent = (token: Token) => token.quoted || !token.value.startsWith("#");
	const firstContent = tokens.find(isContent);
	const joined: Token[] = [];
	for (const [index, token] of tokens.entries()) {
		const previous = joined.at(-1);
		if (
			previous && !previous.quoted && !token.quoted &&
			clockBeforeMeridiem.test(previous.value) &&
			spacedMeridiem.test(token.value)
		) {
			const combined = {
				...previous,
				value: previous.value + token.value,
				end: token.end,
			};
			// A leading h:mm is a duration unless these tokens form a range.
			const couldBeDuration = previous === firstContent && colonDuration.test(previous.value);
			if (!couldBeDuration || clockRange([combined, ...tokens.slice(index + 1).filter(isContent)])) {
				joined[joined.length - 1] = combined;
				continue;
			}
		}
		joined.push(token);
	}
	return joined;
}

/** “9 - 10” is a range and “2h - review” is a duration followed by a note. */
function clockRange(tokens: readonly Token[]) {
	const parts = [];
	for (const token of tokens.slice(0, 3)) {
		if (token.quoted) break;
		parts.push(token.value);
	}
	const match = clockRangePattern.exec(parts.join(" "));
	return match ? { from: match[1]!, to: match[2]!, count: match[0].split(" ").length } : null;
}

function resolveClockRange(day: CalendarDate, zone: string, from: string, to: string) {
	const meridiem = /(?:am|pm)$/i;
	const fromMeridiem = meridiem.exec(from)?.[0];
	const toMeridiem = meridiem.exec(to)?.[0];
	const startsAtNoon = lower(from) === "noon";
	const endsAtNoon = lower(to) === "noon";
	const inferAfterNoon = startsAtNoon && shortClock.test(to);
	const inferFromSuffix = !startsAtNoon && !endsAtNoon &&
		((fromMeridiem == null) !== (toMeridiem == null));
	const ambiguous = "This range is ambiguous. Add am or pm to both times, or use 24-hour times such as 09:00-17:00.";
	// Noon is a fixed time. A short clock after it can take an implied pm.
	if (inferAfterNoon) {
		to += "pm";
	} else if (inferFromSuffix) {
		if (fromMeridiem == null && shortClock.test(from)) from += toMeridiem;
		else if (toMeridiem == null && shortClock.test(to)) to += fromMeridiem;
		else fail(ambiguous);
	}
	const startClock = clock(from);
	const endClock = clock(to);
	const clockMinutes = (endClock.hour - startClock.hour) * 60 + endClock.minute - startClock.minute;
	// Inference is based on the wall clock. DST can change the elapsed duration.
	if ((inferAfterNoon || inferFromSuffix) && (clockMinutes <= 0 || clockMinutes >= 12 * 60))
		fail(ambiguous);
	if (clockMinutes < 0 && shortClock.test(from) && (endsAtNoon || shortClock.test(to)))
		fail(ambiguous);

	return {
		start: localTime(day, zone, from),
		end: localTime(clockMinutes < 0 ? addDays(day, 1) : day, zone, to),
	};
}
type CalendarDate = { year: number; month: number; day: number };
const isoDate = ({ year, month, day }: CalendarDate) =>
	`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
/**
 * `days` after `date` on the calendar alone. Moving a zoned clock instead can
 * land in a skipped hour, which Luxon pushes into the next date, and the zone
 * may have skipped a whole date.
 */
function addDays(date: CalendarDate, days: number): CalendarDate {
	const moved = DateTime.utc(date.year, date.month, date.day).plus({ days });
	return { year: moved.year, month: moved.month, day: moved.day };
}
const calendarDate = (time: DateTime): CalendarDate => ({
	year: time.year,
	month: time.month,
	day: time.day,
});
function localTime(date: CalendarDate, zone: string, value: string): DateTime {
	const { hour, minute } = clock(value);
	const result = DateTime.fromObject(
		{ year: date.year, month: date.month, day: date.day, hour, minute },
		{ zone },
	);
	// Luxon moves a skipped hour, or a whole skipped date, forward instead of
	// marking it invalid.
	if (
		!result.isValid ||
		result.hour !== hour ||
		result.minute !== minute ||
		isoDate(result) !== isoDate(date)
	)
		fail(
			`“${value}” does not exist on ${isoDate(date)} in ${zone}: its clocks skipped it.`,
		);
	if (result.getPossibleOffsets().length > 1)
		fail(
			`“${value}” occurs twice on ${isoDate(date)} in ${zone}. Choose an unambiguous time outside the repeated hour.`,
		);
	return result;
}
/** The calendar date a day word means, counted from today in the account zone. */
function resolveDay(value: string, now: DateTime): CalendarDate {
	const word = lower(value);
	const today = calendarDate(now);
	if (word === "today") return today;
	if (word === "yesterday") return addDays(today, -1);
	const weekday = weekdays.indexOf(word.slice(0, 3));
	if (weekday >= 0)
		return addDays(today, -((now.weekday - weekday - 1 + 7) % 7 || 7));
	// A calendar date; whether the zone had it is localTime's to say.
	const date = DateTime.fromISO(value, { zone: "UTC" });
	if (!date.isValid || date.toISODate() !== value)
		fail(`Invalid calendar date “${value}”.`);
	return calendarDate(date);
}
function distance(a: string, b: string): number {
	const row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		let previous = row[0]!;
		row[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const old = row[j]!;
			row[j] = Math.min(
				row[j]! + 1,
				row[j - 1]! + 1,
				previous + (a[i - 1] === b[j - 1] ? 0 : 1),
			);
			previous = old;
		}
	}
	return row[b.length]!;
}
function resolveItem(
	value: string,
	items: readonly QuickCatalogItem[],
	kind: string,
): QuickCatalogItem {
	const matches = items.filter(
		(item) =>
			lower(item.Code) === lower(value) || lower(item.Name) === lower(value),
	);
	if (matches.length > 1)
		fail(
			`Ambiguous ${kind} “${value}”: ${matches.map((item) => `${item.Code} (${item.Name})`).join(", ")}. Use a unique name or rename duplicate items.`,
		);
	if (matches[0]) return matches[0];
	const suggestions = [...items]
		.sort(
			(a, b) =>
				distance(lower(value), lower(a.Code)) -
				distance(lower(value), lower(b.Code)),
		)
		.slice(0, 3)
		.map((item) => `${item.Code} (${item.Name})`);
	throw new ParseError(
		`Unknown ${kind} “${value}”.${suggestions.length ? ` Try ${suggestions.join(", ")}.` : ` Create a ${kind} first.`}`,
		suggestions,
	);
}

/**
 * How to write a bucket or tag so the parser resolves it back to this one
 * item: its code when no other item's code or name reads the same, otherwise
 * its name when that is unique, otherwise null (no spelling is). `usable`
 * says which spellings the caller can insert: a tag after `#` is one word.
 */
export function uniqueSpelling(
	item: QuickCatalogItem,
	items: readonly QuickCatalogItem[],
	usable: (value: string) => boolean = () => true,
): string | null {
	for (const value of [item.Code, item.Name]) {
		if (!usable(value)) continue;
		const readers = items.filter(
			(other) =>
				lower(other.Code) === lower(value) || lower(other.Name) === lower(value),
		);
		if (readers.length === 1 && readers[0] === item) return value;
	}
	return null;
}

/**
 * `value` quoted as one command token: in double quotes, or in single quotes
 * when it holds a double quote. Null when it holds both, which no token can.
 */
export function quoteToken(value: string): string | null {
	if (!value.includes('"')) return `"${value}"`;
	if (!value.includes("'")) return `'${value}'`;
	return null;
}

export const quickPages = [
	{ Label: "Dashboard", Path: "/dashboard", aliases: ["dashboard", "home"] },
	{
		Label: "Day Summary",
		Path: "/day/",
		aliases: ["day", "today", "day summary"],
	},
	{
		Label: "Month Report",
		Path: "/monthreport",
		aliases: ["month", "month report"],
	},
	{
		Label: "Entry Query",
		Path: "/entryquery",
		aliases: ["query", "entries", "entry query"],
	},
	{ Label: "Buckets", Path: "/buckets", aliases: ["buckets"] },
	{ Label: "Goals", Path: "/goals", aliases: ["goals"] },
	{ Label: "Tags", Path: "/tags", aliases: ["tags"] },
	{ Label: "Settings", Path: "/settings", aliases: ["settings"] },
	{
		Label: "API documentation",
		Path: "/apidocumentation",
		aliases: ["api", "api documentation"],
	},
] as const;

/** Strict grammar: temporal tokens precede free text; quote literal reserved words. */
export function parseQuickEntry(
	text: string,
	context: QuickEntryContext,
): QuickEntryResult {
	try {
		if (!Number.isFinite(context.now)) fail("The current time is unavailable.");
		const now = DateTime.fromSeconds(context.now, { zone: context.zone });
		if (!now.isValid)
			fail(
				"The account timezone or current time is unavailable. Try again after loading Settings.",
			);
		const tokens = tokenize(text);
		if (!tokens.length)
			fail("Type a bucket, e.g. WRK 30m, start WRK, stop, or go month.");
		const navigation = lower(text.trim()).replace(/^go\s+/, "");
		const page = quickPages.find((item) =>
			(item.aliases as readonly string[]).includes(navigation),
		);
		// Bare page names yield to an exact bucket match; “go …” is always navigation.
		const bucketNamedPage = context.buckets.some(
			(item) =>
				!item.Deleted &&
				[item.Code, item.Name].some(
					(value) => lower(value) === lower(text.trim()),
				),
		);
		if (page && (!bucketNamedPage || /^go\s/i.test(text.trim())))
			return {
				Ok: true,
				Intent: {
					Kind: "navigate",
					Label: page.Label,
					Path: page.Path === "/day/" ? `/day/${now.toISODate()}` : page.Path,
				},
			};
		let mode = "";
		if (
			!tokens[0]!.quoted &&
			/^(start|switch|stop|log)$/i.test(tokens[0]!.value)
		)
			mode = lower(tokens.shift()!.value);
		if (mode === "stop") {
			if (tokens.length) fail("Use “stop” on its own.");
			if (!context.runningFlow) fail("Nothing is running.");
			return {
				Ok: true,
				Intent: {
					Kind: "stop",
					ExpectedStartTime: context.runningFlow.StartTime,
				},
			};
		}
		if (!tokens.length) fail(`Choose a bucket after “${mode}”.`);
		const buckets = context.buckets.filter((item) => !item.Deleted);
		// Unquoted multi-word names are supported. Conflicting prefix matches must
		// be quoted. A quoted token is never part of an unquoted name: it is a
		// quoted name on its own, or literal description text.
		const candidates = buckets
			.flatMap((item) => [item.Code, item.Name])
			.filter((value) => {
				const words = tokens.slice(0, value.split(/\s+/).length);
				return (
					words.every((t) => !t.quoted) &&
					lower(words.map((t) => t.value).join(" ")) === lower(value)
				);
			});
		const lengths = [
			...new Set(candidates.map((value) => value.split(/\s+/).length)),
		];
		if (!tokens[0]!.quoted && lengths.length > 1)
			fail(
				"This bucket name has an ambiguous prefix. Quote the full bucket name.",
			);
		const count = tokens[0]!.quoted ? 1 : (lengths[0] ?? 1);
		const bucket = resolveItem(
			tokens
				.splice(0, count)
				.map((t) => t.value)
				.join(" "),
			buckets,
			"bucket",
		);
		const tagItems: QuickCatalogItem[] = [];
		const rest = joinMeridiems(tokens).filter((token) => {
			if (token.quoted || !token.value.startsWith("#")) return true;
			tagItems.push(resolveItem(token.value.slice(1), context.tags, "tag"));
			return false;
		});
		const uniqueTags = [
			...new Map(tagItems.map((tag) => [tag.Id, tag])).values(),
		];
		const base = {
			BucketId: bucket.Id,
			BucketCode: bucket.Code,
			BucketName: bucket.Name,
			TagIds: uniqueTags.map((tag) => tag.Id),
			// A code two tags share does not say which one is meant.
			TagCodes: uniqueTags.map((tag) =>
				context.tags.filter((other) => lower(other.Code) === lower(tag.Code))
					.length > 1
					? `${tag.Code} (${tag.Name})`
					: tag.Code,
			),
			Description: "",
		};
		// A switch now banks the running timer up to this second, which must
		// come after its start: one started this second has nothing to bank.
		const switchNow = (flow: {
			StartTime: number;
		}): Extract<QuickIntent, { Kind: "switch" }> => {
			if (context.now <= flow.StartTime)
				fail("The timer started this second. Switch in a moment.");
			return {
				...base,
				Kind: "switch",
				SplitTimeAgo: 0,
				ExpectedStartTime: flow.StartTime,
			};
		};
		let intent: QuickIntent;
		const first = rest[0];
		const amount =
			first && !first.quoted && !clockRange(rest)
				? duration(first.value)
				: null;
		if (
			amount != null &&
			!rest[1]?.quoted &&
			lower(rest[1]?.value ?? "") === "ago"
		) {
			if (mode === "log")
				fail(
					"“ago” switches a running timer. For a completed entry, omit “ago”.",
				);
			if (!context.runningFlow)
				fail(
					"Nothing is running. Use “start CODE” or log a completed duration without “ago”.",
				);
			if (context.now - amount <= context.runningFlow.StartTime)
				fail(
					"The switch must be after the running timer started. Use a shorter “ago” duration.",
				);
			rest.splice(0, 2);
			intent = {
				...base,
				Kind: "switch",
				SplitTimeAgo: amount,
				ExpectedStartTime: context.runningFlow.StartTime,
			};
		} else if (mode === "start" || mode === "switch") {
			if (amount != null)
				fail("For a timer use “CODE 10m ago”; for an entry use “CODE 10m”.");
			if (mode === "switch" && !context.runningFlow)
				fail("Nothing is running. Use “start CODE” instead.");
			intent = context.runningFlow
				? switchNow(context.runningFlow)
				: { ...base, Kind: "start" };
		} else {
			let day: CalendarDate = calendarDate(now);
			let hasDay = false;
			if (amount != null) rest.shift();
			if (rest[0] && !rest[0].quoted && isDay(rest[0].value)) {
				day = resolveDay(rest.shift()!.value, now);
				hasDay = true;
			}
			let start: DateTime | undefined;
			let end: DateTime | undefined;
			if (amount != null) {
				const anchor =
					!rest[0]?.quoted && /^(from|at)$/i.test(rest[0]?.value ?? "");
				if (anchor) rest.shift();
				if (rest[0] && !rest[0].quoted && /^(\d|noon$)/i.test(rest[0].value)) {
					start = localTime(day, context.zone, rest.shift()!.value);
					end = start.plus({ seconds: amount });
				} else {
					if (hasDay || anchor)
						fail(
							"Add a start time after the day, e.g. “WRK 2h yesterday 3pm”.",
						);
					end = now;
					start = end.minus({ seconds: amount });
				}
			} else {
				const range = clockRange(rest);
				if (range) {
					rest.splice(0, range.count);
					({ start, end } = resolveClockRange(day, context.zone, range.from, range.to));
				} else if (mode === "log" || hasDay)
					fail(
						"Specify a duration or time range, e.g. “WRK 30m” or “WRK yesterday 9am-10am”.",
					);
			}
			if (start && end) {
				if (!start.isValid || !end.isValid)
					fail("This duration is outside the supported date range.");
				if (end.toSeconds() > context.now)
					fail("The entry ends in the future. Choose an earlier day or time.");
				if (end <= start)
					fail(
						"The entry must have a positive duration; equal clock times are ambiguous.",
					);
				if (start.toSeconds() < QUICK_EARLIEST_ENTRY_TIME)
					fail("Entries cannot start before the year 2000.");
				if (end.toSeconds() - start.toSeconds() > QUICK_MAX_ENTRY_SECONDS)
					fail("An entry can be at most 31 days long. Check the duration.");
				intent = {
					...base,
					Kind: "log",
					StartTime: Math.floor(start.toSeconds()),
					EndTime: Math.floor(end.toSeconds()),
				};
			} else
				intent = context.runningFlow
					? switchNow(context.runningFlow)
					: { ...base, Kind: "start" };
		}
		for (const token of rest) {
			if (token.quoted) continue;
			if (buckets.some((item) => lower(item.Code) === lower(token.value)))
				fail(
					`A second bucket “${token.value}” is ambiguous. Quote it if it is description text.`,
				);
			if (
				isDay(token.value) ||
				/^(at|from|ago|tomorrow)$/i.test(token.value) ||
				/^([+-]?\.?\d|noon$)/i.test(token.value)
			)
				fail(
					`Unexpected time or number “${token.value}”. Put time before the description, or quote literal text.`,
				);
		}
		// Preserve the original free text and whitespace, excluding unquoted tags.
		if (rest.length) {
			const start = rest[0]!.start;
			let description = text.slice(start);
			for (const tag of [...tokens].reverse()) {
				if (!tag.quoted && tag.value.startsWith("#") && tag.start >= start)
					description =
						description.slice(0, tag.start - start) +
						description.slice(tag.end - start);
			}
			intent.Description = description.trim();
			const length = [...intent.Description].length;
			if (length > QUICK_MAX_DESCRIPTION_LENGTH)
				fail(
					`The description is ${length} characters; the most is ${QUICK_MAX_DESCRIPTION_LENGTH}. Shorten it.`,
				);
		}
		return { Ok: true, Intent: intent };
	} catch (error) {
		if (!(error instanceof ParseError)) throw error;
		return {
			Ok: false,
			Errors: [error.message],
			Suggestions: error.suggestions,
		};
	}
}
