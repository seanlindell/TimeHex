import { describe, expect, it } from "vitest";
import {
	MAX_INT32,
	MAX_TAGS_PER_ENTRY,
	VARCHAR_MAX_LENGTH,
	parseApiKeyName,
	parseBoundedString,
	parseGoalOverrideBound,
	parseIsoDateParam,
	parseOptionalBoundedString,
	parsePlainObject,
	parsePositiveInt32,
	parsePositiveInt32Array,
	parsePositiveInt32Param,
	parseSafeInteger,
	parseSafeIntegerParam,
} from "~~/shared/utils/inputValidation";
import { GOAL_RANGE_MAX_SECONDS } from "~~/shared/utils/catalogValidation";

describe("shared/utils/inputValidation", () => {
	describe("parsePlainObject", () => {
		it("returns plain objects and rejects null, undefined, arrays, and primitives", () => {
			expect(parsePlainObject({})).toEqual({});
			expect(parsePlainObject({ a: 1 })).toEqual({ a: 1 });
			expect(parsePlainObject(undefined)).toBeNull();
			expect(parsePlainObject(null)).toBeNull();
			expect(parsePlainObject([])).toBeNull();
			expect(parsePlainObject("text")).toBeNull();
			expect(parsePlainObject(42)).toBeNull();
			expect(parsePlainObject(true)).toBeNull();
		});
	});

	describe("parsePositiveInt32", () => {
		it("accepts integers in 1..2147483647", () => {
			expect(parsePositiveInt32(1)).toBe(1);
			expect(parsePositiveInt32(MAX_INT32)).toBe(MAX_INT32);
		});

		it.each([
			0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY,
			MAX_INT32 + 1, 3_000_000_000, "1", "", null, undefined, true, {}, [],
		])("rejects %j", (value) => {
			expect(parsePositiveInt32(value)).toBeNull();
		});
	});

	describe("parsePositiveInt32Param", () => {
		it("accepts positive int32 numbers and strict decimal strings", () => {
			expect(parsePositiveInt32Param(1)).toBe(1);
			expect(parsePositiveInt32Param("1")).toBe(1);
			expect(parsePositiveInt32Param(String(MAX_INT32))).toBe(MAX_INT32);
		});

		it.each([
			0, "0", "-1", "+1", " 1", "1 ", "1.5", "1e3", "Infinity", "NaN", "abc",
			String(MAX_INT32 + 1), "3000000000", "", ["1", "2"], null, undefined, {},
		])("rejects %j", (value) => {
			expect(parsePositiveInt32Param(value)).toBeNull();
		});
	});

	describe("parseSafeInteger and parseSafeIntegerParam", () => {
		it("accepts safe integers and rejects floats/overflow/non-numbers", () => {
			expect(parseSafeInteger(0)).toBe(0);
			expect(parseSafeInteger(-10)).toBe(-10);
			expect(parseSafeInteger(1_700_000_000)).toBe(1_700_000_000);
			expect(parseSafeInteger(1.5)).toBeNull();
			expect(parseSafeInteger(Number.NaN)).toBeNull();
			expect(parseSafeInteger(Number.POSITIVE_INFINITY)).toBeNull();
			expect(parseSafeInteger(Number.MAX_SAFE_INTEGER + 1)).toBeNull();
			expect(parseSafeInteger("10")).toBeNull();

			expect(parseSafeIntegerParam("0")).toBe(0);
			expect(parseSafeIntegerParam("-42")).toBe(-42);
			expect(parseSafeIntegerParam(1700000000)).toBe(1700000000);
			expect(parseSafeIntegerParam("1.5")).toBeNull();
			expect(parseSafeIntegerParam("1e5")).toBeNull();
			expect(parseSafeIntegerParam("9007199254740992")).toBeNull();
			expect(parseSafeIntegerParam(["1", "2"])).toBeNull();
		});
	});

	describe("parsePositiveInt32Array", () => {
		it("accepts arrays of positive int32s up to MAX_TAGS_PER_ENTRY and deduplicates in order", () => {
			expect(parsePositiveInt32Array([])).toEqual([]);
			expect(parsePositiveInt32Array([3, 1, 3, 2])).toEqual([3, 1, 2]);
			const maxList = Array.from({ length: MAX_TAGS_PER_ENTRY }, (_, i) => i + 1);
			expect(parsePositiveInt32Array(maxList)).toEqual(maxList);
			const overLimit = Array.from({ length: MAX_TAGS_PER_ENTRY + 1 }, (_, i) => i + 1);
			expect(parsePositiveInt32Array(overLimit)).toBeNull();
		});

		it.each([
			null, undefined, "1", 123, {}, [0], [-1], [1.5], [MAX_INT32 + 1], ["1"], [null],
		])("rejects %j", (value) => {
			expect(parsePositiveInt32Array(value)).toBeNull();
		});
	});

	describe("parseIsoDateParam", () => {
		it("accepts real yyyy-MM-dd dates and rejects malformed, year-0, partial, negative-year, or repeated values", () => {
			expect(parseIsoDateParam("2026-11-30")).toBe("2026-11-30");
			expect(parseIsoDateParam("2024-02-29")).toBe("2024-02-29");
			for (const bad of [
				"", "not-a-date", "2026", "2026-7-2", "2026-13-45", "2026-02-30",
				"0000-01-01", "0000-12-31",
				"2026-W01-1", "-000001-01-01", "2026-11-30T00:00:00Z",
				["2026-11-30", "2026-11-29"], 20261130, null, undefined,
			]) {
				expect(parseIsoDateParam(bad)).toBeNull();
			}
		});
	});

	describe("parseBoundedString / parseOptionalBoundedString / parseApiKeyName", () => {
		it("enforces string type, no NUL bytes, and Unicode code-point bounds", () => {
			expect(parseBoundedString("")).toBe("");
			expect(parseBoundedString("a".repeat(VARCHAR_MAX_LENGTH))).toBe("a".repeat(VARCHAR_MAX_LENGTH));
			// 255 emoji = 255 code points (510 UTF-16 units) fits PostgreSQL varchar(255).
			const emoji255 = "😀".repeat(VARCHAR_MAX_LENGTH);
			expect(parseBoundedString(emoji255)).toBe(emoji255);
			expect(parseBoundedString("😀".repeat(VARCHAR_MAX_LENGTH + 1))).toBeNull();
			expect(parseBoundedString("a".repeat(VARCHAR_MAX_LENGTH + 1))).toBeNull();
			expect(parseBoundedString("hi\u0000there")).toBeNull();
			expect(parseBoundedString(123)).toBeNull();
			expect(parseBoundedString({ bad: true })).toBeNull();

			expect(parseOptionalBoundedString(undefined)).toEqual({ ok: true, value: undefined });
			expect(parseOptionalBoundedString(null)).toEqual({ ok: true, value: null });
			expect(parseOptionalBoundedString("ok")).toEqual({ ok: true, value: "ok" });
			expect(parseOptionalBoundedString("bad\u0000")).toEqual({ ok: false });
			expect(parseOptionalBoundedString({ bad: true })).toEqual({ ok: false });

			expect(parseApiKeyName("  My iPhone  ")).toBe("My iPhone");
			expect(parseApiKeyName("   ")).toBeNull();
			expect(parseApiKeyName("k".repeat(256))).toBeNull();
			expect(parseApiKeyName("bad\u0000name")).toBeNull();
			expect(parseApiKeyName(123)).toBeNull();
		});
	});

	describe("parseGoalOverrideBound", () => {
		it("accepts null, undefined, and whole seconds in 0..GOAL_RANGE_MAX_SECONDS", () => {
			expect(parseGoalOverrideBound(null)).toEqual({ ok: true, value: null });
			expect(parseGoalOverrideBound(undefined)).toEqual({ ok: true, value: null });
			expect(parseGoalOverrideBound(0)).toEqual({ ok: true, value: 0 });
			expect(parseGoalOverrideBound(GOAL_RANGE_MAX_SECONDS)).toEqual({ ok: true, value: GOAL_RANGE_MAX_SECONDS });

			for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, GOAL_RANGE_MAX_SECONDS + 1, "", "60", {}]) {
				expect(parseGoalOverrideBound(bad)).toEqual({ ok: false });
			}
		});
	});
});
