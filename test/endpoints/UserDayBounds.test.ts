import { beforeEach, describe, expect, it, vi } from "vitest";

const authorizeRequest = vi.fn();
const getQuery = vi.fn();

class MockHttpError extends Error {
	statusCode: number;
	constructor(input: { statusCode: number; statusMessage: string }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
	}
}

vi.mock("~/utils/authorizeRequest", () => ({ default: authorizeRequest }));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("getQuery", getQuery);
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string }) => new MockHttpError(input));

const dayBoundsHandler = (await import("~~/server/api/user/day-bounds.get")).default as unknown as (
	event: unknown,
) => Promise<unknown>;

const getDayBounds = vi.fn();
const event = {
	context: {
		container: {
			resolve: (name: string) => (name === "timezoneService" ? { getDayBounds } : undefined),
		},
	},
};

describe("GET /api/user/day-bounds", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		authorizeRequest.mockResolvedValue({ id: 7 });
		getDayBounds.mockResolvedValue({ DayStart: 1000, NextDayStart: 87400, Morning: 33400, Zones: [{ Since: 0, Name: "Asia/Tokyo" }] });
	});

	it("returns the day bounds for a valid ISO date", async () => {
		getQuery.mockReturnValue({ date: "2026-09-06" });

		const result = await dayBoundsHandler(event);

		expect(getDayBounds).toHaveBeenCalledExactlyOnceWith(7, "2026-09-06");
		expect(result).toEqual({ DayStart: 1000, NextDayStart: 87400, Morning: 33400, Zones: [{ Since: 0, Name: "Asia/Tokyo" }] });
	});

	it.each([
		["missing date", {}],
		["empty date", { date: "" }],
		["invalid calendar date", { date: "2026-02-30" }],
		["partial date", { date: "2026-09" }],
		["timestamp", { date: "2026-09-06T00:00:00Z" }],
		["repeated date param", { date: ["2026-09-06", "2026-09-07"] }],
	])("refuses %s with 400 without calling timezoneService", async (_label, query) => {
		getQuery.mockReturnValue(query);

		await expect(dayBoundsHandler(event)).rejects.toMatchObject({ statusCode: 400 });
		expect(getDayBounds).not.toHaveBeenCalled();
	});
});
