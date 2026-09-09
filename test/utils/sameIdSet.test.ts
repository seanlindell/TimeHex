import { describe, it, expect } from "vitest";
import { sameIdSet } from "~~/shared/utils/sameIdSet";

// This is the change-detection the adjust-timer modal uses to decide whether to
// send `newTags` at all: a reorder or an unchanged selection must count as no
// change, while a same-count swap must count as a change.
describe("sameIdSet", () => {
	it("treats two empty lists as the same set", () => {
		expect(sameIdSet([], [])).toBe(true);
	});

	it("ignores order", () => {
		expect(sameIdSet([1, 2, 3], [3, 1, 2])).toBe(true);
	});

	it("ignores duplicates", () => {
		expect(sameIdSet([1, 1, 2], [2, 1])).toBe(true);
	});

	it("detects a same-count swap", () => {
		expect(sameIdSet([1, 2], [1, 3])).toBe(false);
	});

	it("detects an added tag", () => {
		expect(sameIdSet([1], [1, 2])).toBe(false);
	});

	it("detects a cleared set", () => {
		expect(sameIdSet([1], [])).toBe(false);
	});
});
