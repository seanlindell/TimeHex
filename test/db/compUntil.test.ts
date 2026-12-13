import { describe, it, expect } from "vitest";
import { parseCompUntil } from "~~/shared/db/compUntil";

// #289 (DAT-15): `pnpm billing:comp grant --until` used Date.parse.
describe("parseCompUntil", () => {
	it("reads a calendar date as midnight UTC", () => {
		expect(parseCompUntil("2027-06-01")).toBe(Date.UTC(2027, 5, 1));
		expect(parseCompUntil("2028-02-29")).toBe(Date.UTC(2028, 1, 29));
	});

	it("reads an instant with its offset", () => {
		expect(parseCompUntil("2027-06-01T12:00:00Z")).toBe(Date.UTC(2027, 5, 1, 12));
		expect(parseCompUntil("2027-06-01T12:00:00+02:00")).toBe(Date.UTC(2027, 5, 1, 10));
		expect(parseCompUntil("2027-06-01T12:00Z")).toBe(Date.UTC(2027, 5, 1, 12));
		expect(parseCompUntil("2027-06-01T12:00:00-14:00")).toBe(Date.UTC(2027, 6 - 1, 2, 2));
		expect(parseCompUntil("2027-06-01T12:00:00.500Z")).toBe(Date.UTC(2027, 5, 1, 12, 0, 0, 500));
	});

	it.each(["2027-02-30", "2027-02-29", "2027-13-01", "2027-06-31", "2027-06-01T25:00:00Z"])(
		"refuses %s, which is no real date, instead of rolling it over",
		(text) => {
			expect(() => parseCompUntil(text)).toThrow("not a real date");
		},
	);

	it.each(["2027-06-01T00:00:00", "foo 1", "June 1, 2027", "2027-6-1", "1780000000000", "", "2027-06-01T12:00:00+02:60", "2027-06-01T12:00:00+25:00"])(
		"refuses %j, which is not a date or an instant with an offset",
		(text) => {
			expect(() => parseCompUntil(text)).toThrow("is not a date");
		},
	);
});
