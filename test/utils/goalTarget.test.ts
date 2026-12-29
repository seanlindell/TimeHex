import { describe, expect, it } from "vitest";
import { goalTarget } from "../../app/utils/goalTarget";

describe("goalTarget", () => {
	it.each([
		[21600, null, "at least 6h"],
		[27000, null, "at least 7h\u00a030m"],
		[null, 7200, "at most 2h"],
		[21600, 32400, "6h to 9h"],
		[3600, 3600, "exactly 1h"],
		[0, 7200, "at most 2h"],
		[null, 0, "at most 0m"],
		[0, null, null],
		[null, null, null],
	])("min %s, max %s reads %s", (min, max, expected) => {
		expect(goalTarget(min, max)).toBe(expected);
	});
});
