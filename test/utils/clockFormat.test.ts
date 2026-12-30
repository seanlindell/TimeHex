import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import {
	chosenHourCycle,
	clockPattern,
	formatClock,
	formatHour,
	formatWallClock,
	isClockFormat,
	localeHourCycle,
} from "../../shared/utils/clockFormat";

const at = (time: string) => DateTime.fromISO(`2026-12-28T${time}`, { zone: "utc" });

describe("clock format", () => {
	it("knows its three values", () => {
		expect(["automatic", "12_hour", "24_hour"].every(isClockFormat)).toBe(true);
		for (const value of ["12", "h23", "", null, undefined, 24]) expect(isClockFormat(value)).toBe(false);
	});

	it("leaves Automatic to the caller", () => {
		expect(chosenHourCycle("automatic")).toBeUndefined();
		expect(chosenHourCycle("12_hour")).toBe("h12");
		expect(chosenHourCycle("24_hour")).toBe("h23");
	});

	it("reads a locale's clock", () => {
		expect(localeHourCycle("en-US")).toBe("h12");
		expect(localeHourCycle("de-DE")).toBe("h23");
		expect(localeHourCycle("en-GB")).toBe("h23");
	});

	it.each([
		["00:05:09", "12:05 AM", "00:05", "12:05:09 AM", "00:05:09"],
		["09:30:00", "9:30 AM", "09:30", "9:30:00 AM", "09:30:00"],
		["12:00:00", "12:00 PM", "12:00", "12:00:00 PM", "12:00:00"],
		["23:59:59", "11:59 PM", "23:59", "11:59:59 PM", "23:59:59"],
	])("writes %s on both clocks", (time, twelve, twentyFour, twelveSeconds, twentyFourSeconds) => {
		expect(formatClock(at(time), "h12")).toBe(twelve);
		expect(formatClock(at(time), "h23")).toBe(twentyFour);
		expect(formatClock(at(time), "h12", { seconds: true })).toBe(twelveSeconds);
		expect(formatClock(at(time), "h23", { seconds: true })).toBe(twentyFourSeconds);
	});

	it("writes the same text whatever locale the engine or the DateTime has", () => {
		expect(formatClock(at("15:05").setLocale("ja-JP"), "h12", { date: "LLL d, yyyy" })).toBe("Dec 28, 2026, 3:05 PM");
	});

	// An account that never touches the setting sees what these places showed
	// before it: Luxon's en-US presets. `\s` because engines differ in the space.
	it.each(["00:05", "09:30", "12:00", "23:59"])("matches the presets it replaced at %s", (time) => {
		const plain = (text: string) => text.replace(/\s/g, " ");
		const dateTime = at(time).setLocale("en-US");
		expect(formatClock(dateTime, "h12")).toBe(plain(dateTime.toLocaleString(DateTime.TIME_SIMPLE)));
		expect(formatClock(dateTime, "h12", { date: "LLL d, yyyy" })).toBe(plain(dateTime.toLocaleString(DateTime.DATETIME_MED)));
		expect(formatClock(dateTime, "h12", { date: "LLL d, yyyy", seconds: true })).toBe(plain(dateTime.toLocaleString(DateTime.DATETIME_MED_WITH_SECONDS)));
	});

	it("gives Luxon tokens for a pattern of the caller's own", () => {
		expect(clockPattern("h12")).toBe("h:mm a");
		expect(clockPattern("h23", { seconds: true })).toBe("HH:mm:ss");
	});

	it("rewrites a wall clock, the chart's end-of-day 24:00 included", () => {
		expect(formatWallClock("00:00", "h12")).toBe("12:00 AM");
		expect(formatWallClock("13:07", "h12")).toBe("1:07 PM");
		expect(formatWallClock("24:00", "h12")).toBe("12:00 AM");
		expect(formatWallClock("24:00", "h23")).toBe("24:00");
		expect(formatWallClock("", "h12")).toBe("");
	});

	it("labels a whole hour", () => {
		expect([0, 9, 12, 21].map((hour) => formatHour(hour, "h12"))).toEqual(["12am", "9am", "12pm", "9pm"]);
		expect([0, 9, 12, 21].map((hour) => formatHour(hour, "h23"))).toEqual(["00:00", "09:00", "12:00", "21:00"]);
	});
});
