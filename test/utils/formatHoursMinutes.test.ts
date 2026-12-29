import { describe, expect, it } from "vitest";
import formatHoursMinutes from "../../app/utils/formatHoursMinutes";

describe("formatHoursMinutes", () => {
	it.each([
		[0, "0m"],
		[20, "20s"],
		[59.9, "59s"],
		[60, "1m"],
		[2100, "35m"],
		[3599, "59m"],
		[3600, "1h"],
		[24300, "6h 45m"],
		[24359, "6h 45m"],
		[90000, "25h"],
		[-5, "0m"],
	])("shows %s seconds as %s", (seconds, shown) => {
		expect(formatHoursMinutes(seconds)).toBe(shown);
	});
});
