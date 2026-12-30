import { describe, expect, it } from "vitest";
import { goalBar } from "../../app/utils/goalBar";

describe("goalBar", () => {
	it("fills towards a minimum and marks it only once it is passed", () => {
		expect(goalBar(1800, 3600, null)).toEqual({ fill: 50, marks: [] });
		expect(goalBar(7200, 3600, null)).toEqual({ fill: 100, marks: [50] });
	});

	it("leaves room past a maximum, so reaching it is not a full bar and passing it shows", () => {
		const reached = goalBar(7200, null, 7200);
		expect(reached.fill).toBeCloseTo(86.96, 1);
		expect(reached.marks[0]).toBeCloseTo(86.96, 1);
		const over = goalBar(9900, null, 7200);
		expect(over.fill).toBe(100);
		expect(over.marks[0]).toBeCloseTo(72.73, 1);
	});

	it("draws an empty bar without marks for a goal with no bounds", () => {
		expect(goalBar(0, null, null)).toEqual({ fill: 0, marks: [] });
	});
});
