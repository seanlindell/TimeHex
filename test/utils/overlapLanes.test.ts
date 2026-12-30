import { describe, expect, it } from "vitest";
import { overlapLanes } from "../../app/utils/overlapLanes";

const at = (hour: number, minute = 0) => hour * 3600 + minute * 60;
const lanesOf = (...entries: [start: number, end: number][]) => {
	const placed = overlapLanes(entries.map(([start, end], id) => ({ id, start, end })));
	return entries.map((_, id) => placed.get(id));
};

describe("overlapLanes", () => {
	it("gives entries that follow each other the whole height", () => {
		expect(lanesOf([at(9), at(10)], [at(10), at(11)], [at(13), at(14)])).toEqual(Array(3).fill({ lane: 0, lanes: 1 }));
	});

	it("puts two entries over the same hours beside each other", () => {
		expect(lanesOf([at(9), at(10)], [at(9), at(10)])).toEqual([{ lane: 0, lanes: 2 }, { lane: 1, lanes: 2 }]);
	});

	it("reuses a lane that is free again, and splits only the stretch that overlaps", () => {
		expect(lanesOf([at(9), at(17)], [at(10), at(11)], [at(12), at(13)], [at(18), at(19)])).toEqual([
			{ lane: 0, lanes: 2 },
			{ lane: 1, lanes: 2 },
			{ lane: 1, lanes: 2 },
			{ lane: 0, lanes: 1 },
		]);
	});

	it("takes the entries in any order", () => {
		expect(lanesOf([at(10), at(12)], [at(9), at(11)])).toEqual([{ lane: 1, lanes: 2 }, { lane: 0, lanes: 2 }]);
	});

	it("does not split for less than a minute", () => {
		expect(lanesOf([at(9), at(10) + 59], [at(10), at(11)])).toEqual(Array(2).fill({ lane: 0, lanes: 1 }));
		expect(lanesOf([at(9), at(10, 1)], [at(10), at(11)])).toEqual([{ lane: 0, lanes: 2 }, { lane: 1, lanes: 2 }]);
	});
});
