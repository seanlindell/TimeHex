import { describe, it, expect } from "vitest";
import formatFlowDuration from "~~/app/utils/formatFlowDuration";

describe("formatFlowDuration", () => {
	it("formats elapsed time as H:MM:SS with hours always shown", () => {
		expect(formatFlowDuration(9_000, 0)).toBe("0:00:09");
		expect(formatFlowDuration(3_725_000, 0)).toBe("1:02:05");
		expect(formatFlowDuration(1_110_294_000, 0)).toBe("308:24:54");
	});

	it("measures from the start time rather than from the epoch", () => {
		expect(formatFlowDuration(1_000_000_065_000, 1_000_000_000)).toBe("0:01:05");
	});

	// The client's timestamp only ticks once a second, and `start_time` is stamped
	// by the server, so a flow that has just started can carry a StartTime the
	// client clock has not reached yet. Flooring a negative delta used to render
	// "-1:-1:-1"; the duration is clamped at zero instead.
	it("clamps a start time in the future to zero", () => {
		expect(formatFlowDuration(10_050, 11)).toBe("0:00:00");
		expect(formatFlowDuration(10_050, 12)).toBe("0:00:00");
		expect(formatFlowDuration(0, 3_600)).toBe("0:00:00");
	});
});
