import { describe, it, expect } from "vitest";
import {
	CATALOG_NAME_MAX_LENGTH,
	catalogIdentityErrors,
	GOAL_TIME_TYPES,
	catalogCodeError,
	catalogColorError,
	catalogNameError,
	goalWeightError,
	normalizeCatalogCode,
	normalizeCatalogName,
	validateCatalogIdentity,
	validateGoalBuckets,
	validateGoalFavorite,
	validateGoalRanges,
	validateGoalWeight,
} from "~~/shared/utils/catalogValidation";

describe("catalogNameError", () => {
	it("accepts an ordinary name", () => {
		expect(catalogNameError("Deep Work")).toBeNull();
		expect(catalogNameError("N".repeat(CATALOG_NAME_MAX_LENGTH))).toBeNull();
	});

	// The write that opened issue #162 had an empty name.
	it.each(["", "   ", "\t\n", undefined, null, 42, {}])("refuses %s", (value) => {
		expect(catalogNameError(value)).toBe("Name is required.");
	});

	it("refuses a NUL character, which PostgreSQL text can't hold", () => {
		expect(catalogNameError("Deep\u0000Work")).toBe("Name can't contain a NUL character.");
	});

	it("refuses a name longer than the column", () => {
		expect(catalogNameError("N".repeat(CATALOG_NAME_MAX_LENGTH + 1))).toBe("Name must be 255 characters or fewer.");
	});

	// Postgres counts characters; `.length` counts UTF-16 units, so a name of
	// 128 emoji is 256 to JavaScript and 128 to the column.
	it("counts code points, not UTF-16 units", () => {
		expect(catalogNameError("😀".repeat(CATALOG_NAME_MAX_LENGTH))).toBeNull();
		expect(catalogNameError("😀".repeat(CATALOG_NAME_MAX_LENGTH + 1))).toBe("Name must be 255 characters or fewer.");
	});

	// Length is measured after trimming, so padding cannot push a name over.
	it("measures the trimmed name", () => {
		expect(catalogNameError(`  ${"N".repeat(CATALOG_NAME_MAX_LENGTH)}  `)).toBeNull();
	});
});

describe("catalogCodeError", () => {
	it.each(["ABC", "ABCD", "A1B", "123", "abc", " abcd "])("accepts %s", (value) => {
		expect(catalogCodeError(value)).toBeNull();
	});

	it.each(["", "   ", undefined, null, 123])("refuses %s as missing", (value) => {
		expect(catalogCodeError(value)).toBe("Code is required.");
	});

	it.each(["A", "AB", "ABCDE", "A-B", "A B", "ÅBC", "AB!"])("refuses %s as malformed", (value) => {
		expect(catalogCodeError(value)).toBe("Code must be 3 or 4 letters or digits, such as WRK.");
	});
});

describe("normalizeCatalogName / normalizeCatalogCode", () => {
	it("trims names and upper-cases codes", () => {
		expect(normalizeCatalogName("  Deep Work \n")).toBe("Deep Work");
		expect(normalizeCatalogCode("  wrk ")).toBe("WRK");
	});

	it("turns anything that is not a string into an empty string", () => {
		expect(normalizeCatalogName(null)).toBe("");
		expect(normalizeCatalogCode(7)).toBe("");
	});
});

describe("catalogColorError", () => {
	it.each(["#4f46e5", "#4F46E5", "#abc", " #abc "])("accepts %s", (value) => {
		expect(catalogColorError(value)).toBeNull();
	});

	it.each(["", "  ", undefined, null, 0xffffff])("refuses %s as missing", (value) => {
		expect(catalogColorError(value)).toBe("Color is required.");
	});

	// The five-digit color from the issue, plus the alpha forms CSS reads but
	// the pickers never produce.
	it.each(["#f4a2b", "#abcd", "#4f46e5ff", "4f46e5", "red", "#gggggg"])("refuses %s as malformed", (value) => {
		expect(catalogColorError(value)).toBe("Color must be a six-digit hex value such as #4f46e5.");
	});
});

describe("validateCatalogIdentity", () => {
	it("returns the normalized trio", () => {
		expect(validateCatalogIdentity({ name: "  Work ", code: "wrk", color: "#ABC" })).toEqual({
			identity: { name: "Work", code: "WRK", color: "#aabbcc" },
			error: null,
		});
	});

	it("reports the first field that fails, name before code before color", () => {
		expect(validateCatalogIdentity({ name: "", code: "W", color: "#f4a2b" }).error).toBe("Name is required.");
		expect(validateCatalogIdentity({ name: "Work", code: "W", color: "#f4a2b" }).error).toBe(
			"Code must be 3 or 4 letters or digits, such as WRK.",
		);
		expect(validateCatalogIdentity({ name: "Work", code: "WRK", color: "#f4a2b" }).error).toBe(
			"Color must be a six-digit hex value such as #4f46e5.",
		);
	});

	describe("with a stored row", () => {
		const stored = { name: "", code: "W", color: "#f4a2b" };

		// Rows written before these rules exist are not rewritten, so a client
		// that reads one and posts it back with one field changed still saves.
		it("lets every stored value back through unchanged", () => {
			expect(validateCatalogIdentity({ name: "", code: "W", color: "#f4a2b" }, stored)).toEqual({
				identity: { name: "", code: "W", color: "#f4a2b" },
				error: null,
			});
		});

		// Whitespace that normalizes back to the stored value is the stored
		// value, so an empty name stays exempt rather than becoming a new write.
		it("treats a value that normalizes to the stored one as unchanged", () => {
			expect(validateCatalogIdentity({ ...stored, name: "   " }, stored).error).toBeNull();
			expect(validateCatalogIdentity({ ...stored, code: " w " }, stored).error).toBeNull();
		});

		it("fills in the stored value for a field that was not sent", () => {
			expect(validateCatalogIdentity({ name: "Renamed" }, stored)).toEqual({
				identity: { name: "Renamed", code: "W", color: "#f4a2b" },
				error: null,
			});
		});

		// A key the client never sent arrives as undefined; an explicit null is a
		// value it chose to send, and a required field set to null is a malformed
		// request rather than an omission.
		it.each([
			[{ name: null }, "Name is required."],
			[{ code: null }, "Code is required."],
			[{ color: null }, "Color is required."],
		])("refuses %o rather than treating null as an omission", (input, error) => {
			// A row whose stored values are all valid, so nothing here is exempt.
			const validRow = { name: "Work", code: "WRK", color: "#4f46e5" };

			expect(validateCatalogIdentity({ ...input }, validRow).error).toBe(error);
		});

		// The comparison is against what was submitted, before normalization:
		// these values would each look like a change once normalized, and
		// refusing them would strand a row that was editable before.
		it("exempts a legacy value that normalization would alter", () => {
			const legacy = { name: "  ", code: "ab", color: "#abcd" };

			expect(validateCatalogIdentity(legacy, legacy)).toEqual({ identity: legacy, error: null });
		});

		// The exemption is per field: changing one to another invalid value is
		// still a new invalid write.
		it.each([
			[{ ...stored, name: "N".repeat(256) }, "Name must be 255 characters or fewer."],
			[{ ...stored, code: "WO" }, "Code must be 3 or 4 letters or digits, such as WRK."],
			[{ ...stored, color: "#12345" }, "Color must be a six-digit hex value such as #4f46e5."],
		])("still refuses %o", (input, error) => {
			expect(validateCatalogIdentity(input, stored).error).toBe(error);
		});
	});
});

// The forms mark the field that is wrong, the services report the first reason;
// both read the same answers, exemptions included.
describe("catalogIdentityErrors", () => {
	it("reports every field at once", () => {
		expect(catalogIdentityErrors({ name: "", code: "W", color: "#f4a2b" }).errors).toEqual({
			name: "Name is required.",
			code: "Code must be 3 or 4 letters or digits, such as WRK.",
			color: "Color must be a six-digit hex value such as #4f46e5.",
		});
	});

	it("clears the fields a stored row exempts", () => {
		const legacyRow = { name: "Work", code: "W", color: "#abcd" };

		expect(catalogIdentityErrors({ ...legacyRow, name: "" }, legacyRow).errors).toEqual({
			name: "Name is required.",
			code: null,
			color: null,
		});
	});
});

describe("goalWeightError / validateGoalWeight", () => {
	it("accepts positive finite numbers, including numeric strings", () => {
		expect(validateGoalWeight(1)).toEqual({ weight: 1, error: null });
		expect(validateGoalWeight(0.05)).toEqual({ weight: 0.05, error: null });
		expect(validateGoalWeight("2.5")).toEqual({ weight: 2.5, error: null });
		expect(validateGoalWeight(1000)).toEqual({ weight: 1000, error: null });
	});

	it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "heavy", null, undefined, {}])(
		"refuses %s as not a number",
		(value) => {
			expect(goalWeightError(value)).toBe("Weight must be a number.");
		},
	);

	// Zero is refused as well as the negatives: the day's percentage divides by
	// the sum of the weights, so an all-zero set would produce NaN.
	it.each([0, -1, -0.5])("refuses %s as not positive", (value) => {
		expect(goalWeightError(value)).toBe("Weight must be greater than 0.");
	});

	it("refuses a weight past the documented ceiling", () => {
		expect(goalWeightError(1001)).toBe("Weight must be at most 1000.");
	});
});

describe("validateGoalRanges", () => {
	it("keeps only the three stored fields", () => {
		expect(
			validateGoalRanges([{ Id: 9, TimeGoalId: 4, Minimum: 60, Maximum: 120, TimeType: "weekdays" }]),
		).toEqual({ ranges: [{ Minimum: 60, Maximum: 120, TimeType: "weekdays" }], error: null });
	});

	it("accepts an empty list and unbounded ends", () => {
		expect(validateGoalRanges([])).toEqual({ ranges: [], error: null });
		expect(validateGoalRanges([{ Minimum: null, Maximum: null, TimeType: "all_days" }])).toEqual({
			ranges: [{ Minimum: null, Maximum: null, TimeType: "all_days" }],
			error: null,
		});
	});

	it("accepts every day type the schema has", () => {
		for (const timeType of GOAL_TIME_TYPES) {
			expect(validateGoalRanges([{ Minimum: 0, Maximum: null, TimeType: timeType }]).error).toBeNull();
		}
	});

	it.each([null, undefined, "all_days", { Minimum: 0 }])("refuses %s as a list", (value) => {
		expect(validateGoalRanges(value)).toEqual({ ranges: null, error: "Goal ranges must be a list." });
	});

	it("refuses an entry that is not an object", () => {
		expect(validateGoalRanges(["all_days"]).error).toBe("Each goal range must be an object.");
	});

	// `"toString" in lookup` is true — an own-property check is what keeps this
	// from reaching the Postgres enum as a 500.
	it.each(["toString", "constructor", "hasOwnProperty"])("refuses the inherited key %s", (timeType) => {
		expect(validateGoalRanges([{ Minimum: 0, Maximum: null, TimeType: timeType }]).ranges).toBeNull();
	});

	it("refuses an unknown day type", () => {
		expect(validateGoalRanges([{ Minimum: 0, Maximum: null, TimeType: "someday" }]).error).toBe(
			"Goal range TimeType must be one of: all_days, monday, tuesday, wednesday, thursday, friday, saturday, sunday, weekdays, weekends.",
		);
	});

	// A range is compared against one day's logged time, so a bound above 24
	// hours is not a demanding goal but an unreachable one.
	it.each([
		[{ Minimum: -1, Maximum: null }, "Minimum must be a whole number of seconds between 0 and 604800."],
		[{ Minimum: 604801, Maximum: null }, "Minimum must be a whole number of seconds between 0 and 604800."],
		[{ Minimum: 1.5, Maximum: null }, "Minimum must be a whole number of seconds between 0 and 604800."],
		[{ Minimum: Number.NaN, Maximum: null }, "Minimum must be a whole number of seconds between 0 and 604800."],
		[{ Minimum: "60", Maximum: null }, "Minimum must be a whole number of seconds between 0 and 604800."],
		[{ Minimum: null, Maximum: -1 }, "Maximum must be a whole number of seconds between 0 and 604800."],
		[{ Minimum: null, Maximum: Number.POSITIVE_INFINITY }, "Maximum must be a whole number of seconds between 0 and 604800."],
	])("refuses the bounds %o", (bounds, error) => {
		expect(validateGoalRanges([{ ...bounds, TimeType: "all_days" }]).error).toBe(error);
	});

	it("refuses an inverted range", () => {
		expect(validateGoalRanges([{ Minimum: 120, Maximum: 60, TimeType: "all_days" }]).error).toBe(
			"Minimum must not exceed maximum.",
		);
	});

	it("accepts a range whose ends are equal", () => {
		expect(validateGoalRanges([{ Minimum: 60, Maximum: 60, TimeType: "all_days" }]).error).toBeNull();
	});

	it("reports the first bad entry in a list of many", () => {
		expect(
			validateGoalRanges([
				{ Minimum: 0, Maximum: null, TimeType: "weekdays" },
				{ Minimum: 120, Maximum: 60, TimeType: "weekends" },
			]).error,
		).toBe("Minimum must not exceed maximum.");
	});
});

describe("validateGoalBuckets", () => {
	it("accepts a list of bucket ids, including an empty one", () => {
		expect(validateGoalBuckets([1, 2])).toEqual({ buckets: [1, 2], error: null });
		expect(validateGoalBuckets([])).toEqual({ buckets: [], error: null });
	});

	it.each([null, undefined, 5, "1,2", [0], [-1], [1.5], ["1"], [null]])("refuses %s", (value) => {
		expect(validateGoalBuckets(value)).toEqual({ buckets: null, error: "Buckets must be a list of bucket ids." });
	});
});

describe("validateGoalFavorite", () => {
	it("accepts booleans", () => {
		expect(validateGoalFavorite(true)).toEqual({ favorite: true, error: null });
		expect(validateGoalFavorite(false)).toEqual({ favorite: false, error: null });
	});

	// An edit versions the goal from the body it was given, so a missing flag
	// cannot mean "no" — that would clear the star on a goal being renamed.
	// "false" and 0 are truthy-adjacent traps, so nothing is coerced either.
	it.each([undefined, null, "true", "false", 0, 1])("refuses %s", (value) => {
		expect(validateGoalFavorite(value)).toEqual({ favorite: null, error: "Favorite must be true or false." });
	});
});
