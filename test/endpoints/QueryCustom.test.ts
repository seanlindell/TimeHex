import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReportService } from "~~/app/utils/server/services/ReportService";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import type { EntrySearchInput, IEntryService } from "~~/app/utils/server/services/interfaces/IEntryService";
import type { IBucketService } from "~~/app/utils/server/services/interfaces/IBucketService";
import type { QueryRangeView } from "~~/shared/types/view/QueryRangeView";
import { mockTimezoneService } from "../helpers/mocks";
import { extractRouteMeta, routeFiles } from "../openapi/extractRouteMeta";

// Regression tests for GET /api/query/custom (API-9, GOAL-4, TST-3).

const authorizeRequest = vi.fn();
const getQuery = vi.fn();

class MockHttpError extends Error {
	statusCode: number;
	constructor(input: { statusCode: number; statusMessage: string }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
	}
}

vi.mock("~/utils/authorizeRequest", () => ({
	default: authorizeRequest,
}));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineRouteMeta", () => undefined);
vi.stubGlobal("getQuery", getQuery);
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string }) => new MockHttpError(input));

type Handler = (event: unknown) => Promise<unknown>;
const queryCustomHandler = (await import("~~/server/api/query/custom.get")).default as unknown as Handler;
const queryDefaultRangeHandler = (await import("~~/server/api/query/default-range.get")).default as unknown as Handler;

describe("GET /api/query/custom", () => {
	const searchEntries = vi.fn();
	const emptyResult = { Query: [], EntryCount: 0, TotalDuration: 0, FormattedDuration: "00:00" };

	const makeEvent = () => ({
		method: "GET",
		context: {
			container: {
				resolve: (name: string) => (name === "entryService" ? { searchEntries } : undefined),
			},
		},
	});

	beforeEach(() => {
		vi.clearAllMocks();
		authorizeRequest.mockResolvedValue({ id: 7 });
		searchEntries.mockResolvedValue(emptyResult);
	});

	it("accepts the earliest documented month range for an account ahead of UTC", async () => {
		const timezoneService = mockTimezoneService();
		vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], "Asia/Tokyo"));
		const reportService = new ReportService({
			timezoneService,
			bucketService: {} as IBucketService,
			entryService: {} as IEntryService,
		});
		getQuery.mockReturnValue({ month: "1970-01" });
		const range = await queryDefaultRangeHandler({
			context: { container: { resolve: () => reportService } },
		}) as QueryRangeView;
		expect(range).toEqual({ StartTime: 0, EndTime: 2646000 });

		getQuery.mockReturnValue({ start: String(range.StartTime), end: String(range.EndTime) });
		await expect(queryCustomHandler(makeEvent())).resolves.toEqual(emptyResult);
		expect(searchEntries).toHaveBeenCalledExactlyOnceWith(7, expect.objectContaining({
			startTime: 0,
			endTime: 2646000,
		}));
	});

	it("API-9: refuses missing start or end with 400 before calling entryService", async () => {
		getQuery.mockReturnValue({});
		await expect(queryCustomHandler(makeEvent())).rejects.toMatchObject({ statusCode: 400 });

		getQuery.mockReturnValue({ start: "1700000000" });
		await expect(queryCustomHandler(makeEvent())).rejects.toMatchObject({ statusCode: 400 });

		getQuery.mockReturnValue({ end: "1700003600" });
		await expect(queryCustomHandler(makeEvent())).rejects.toMatchObject({ statusCode: 400 });

		expect(searchEntries).not.toHaveBeenCalled();
	});

	it.each([
		["non-numeric start", { start: "abc", end: "1700003600" }],
		["negative start", { start: "-1", end: "1700003600" }],
		["malformed decimal start", { start: "1700.0.1", end: "1700003600" }],
		["scientific notation start", { start: "1e9", end: "1700003600" }],
		["unsafe-integer start", { start: "9007199254740992", end: "1700003600" }],
		["above-maximum decimal end (9007199254740991.4)", { start: "1700000000", end: "9007199254740991.4" }],
		["unsafe-integer decimal end", { start: "1700000000", end: "9007199254740991.9" }],
		["repeated start", { start: ["1700000000", "1700000100"], end: "1700003600" }],
		["empty end", { start: "1700000000", end: "" }],
		["non-numeric minDuration", { start: "1700000000", end: "1700003600", minDuration: "abc" }],
		["negative minDuration", { start: "1700000000", end: "1700003600", minDuration: "-1" }],
		["non-numeric maxDuration", { start: "1700000000", end: "1700003600", maxDuration: "abc" }],
		["negative maxDuration", { start: "1700000000", end: "1700003600", maxDuration: "-10" }],
		["fractional maxDuration", { start: "1700000000", end: "1700003600", maxDuration: "10.5" }],
		["non-numeric bucketIds", { start: "1700000000", end: "1700003600", bucketIds: "abc" }],
		["zero bucketIds", { start: "1700000000", end: "1700003600", bucketIds: "0" }],
		["over-int32 bucketIds", { start: "1700000000", end: "1700003600", bucketIds: "3000000000" }],
		["fractional bucketIds", { start: "1700000000", end: "1700003600", bucketIds: ["1", "2.5"] }],
		["non-numeric tagIds", { start: "1700000000", end: "1700003600", tagIds: "abc" }],
		["over-int32 tagIds", { start: "1700000000", end: "1700003600", tagIds: "3000000000" }],
		["repeated description", { start: "1700000000", end: "1700003600", description: ["a", "b"] }],
		["NUL byte in description", { start: "1700000000", end: "1700003600", description: "bad\u0000text" }],
		["invalid matchRule", { start: "1700000000", end: "1700003600", matchRule: "bogus" }],
		["repeated matchRule", { start: "1700000000", end: "1700003600", matchRule: ["bucket_or_all_tags", "bucket_and_all_tags"] }],
	])("API-9: refuses %s with 400", async (_label, query) => {
		getQuery.mockReturnValue(query);

		await expect(queryCustomHandler(makeEvent())).rejects.toMatchObject({ statusCode: 400 });
		expect(searchEntries).not.toHaveBeenCalled();
	});

	it("floors finite decimal start/end timestamps from an already-open pre-upgrade tab without IEEE-754 rounding", async () => {
		getQuery.mockReturnValue({
			start: "1793505600.25",
			end: "1796097599.999999999",
			minDuration: "0",
			maxDuration: "86399",
		});

		await queryCustomHandler(makeEvent());

		expect(searchEntries).toHaveBeenCalledWith(7, expect.objectContaining({
			startTime: 1793505600,
			endTime: 1796097599,
			minDuration: 0,
			maxDuration: 86399,
		}));
	});

	it("accepts exact MAX_SAFE_INTEGER with trailing zero fraction", async () => {
		getQuery.mockReturnValue({
			start: "0",
			end: "9007199254740991.000",
		});

		await queryCustomHandler(makeEvent());

		expect(searchEntries).toHaveBeenCalledWith(7, expect.objectContaining({
			startTime: 0,
			endTime: 9007199254740991,
		}));
	});

	it("defaults omitted minDuration to 0 and omitted maxDuration to null (no maximum)", async () => {
		getQuery.mockReturnValue({ start: "1700000000", end: "1700003600" });

		await queryCustomHandler(makeEvent());

		expect(searchEntries).toHaveBeenCalledWith(7, {
			startTime: 1700000000,
			endTime: 1700003600,
			minDuration: 0,
			maxDuration: null,
			bucketIds: [],
			description: null,
			tagIds: [],
			matchRule: "bucket_or_all_tags",
		} satisfies EntrySearchInput);
	});

	it("accepts maxDuration above 24 hours", async () => {
		getQuery.mockReturnValue({
			start: "1700000000",
			end: "1700200000",
			minDuration: "3600",
			maxDuration: "172800",
		});

		await queryCustomHandler(makeEvent());

		expect(searchEntries).toHaveBeenCalledWith(7, expect.objectContaining({
			minDuration: 3600,
			maxDuration: 172800,
		}));
	});

	it("API-9: deduplicates repeated bucketIds and tagIds", async () => {
		getQuery.mockReturnValue({
			start: "1700000000",
			end: "1700003600",
			bucketIds: ["2", "2", "5"],
			tagIds: ["9", "9", "4"],
			matchRule: "bucket_and_all_tags",
		});

		await queryCustomHandler(makeEvent());

		expect(searchEntries).toHaveBeenCalledWith(7, expect.objectContaining({
			bucketIds: [2, 5],
			tagIds: [9, 4],
			matchRule: "bucket_and_all_tags",
		}));
	});

	it("treats an empty description string as null", async () => {
		getQuery.mockReturnValue({
			start: "1700000000",
			end: "1700003600",
			description: "",
		});

		await queryCustomHandler(makeEvent());

		expect(searchEntries).toHaveBeenCalledWith(7, expect.objectContaining({
			description: null,
		}));
	});

	it("publishes the enforced numeric bounds in OpenAPI parameter schemas", () => {
		const route = routeFiles().find((file) => file.file === "server/api/query/custom.get.ts");
		expect(route).toBeDefined();
		const meta = extractRouteMeta(route!);
		const params = meta?.openAPI?.parameters ?? [];
		const byName = new Map(params.map((param) => [param.name, param.schema as Record<string, unknown>]));

		expect(byName.get("start")).toMatchObject({ type: "number", minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
		expect(byName.get("end")).toMatchObject({ type: "number", minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
		expect(byName.get("minDuration")).toMatchObject({ type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
		expect(byName.get("maxDuration")).toMatchObject({ type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
		expect(byName.get("bucketIds")).toMatchObject({
			type: "array",
			items: { type: "integer", minimum: 1, maximum: 2_147_483_647 },
		});
		expect(byName.get("tagIds")).toMatchObject({
			type: "array",
			items: { type: "integer", minimum: 1, maximum: 2_147_483_647 },
		});
	});
});

describe("GET /api/query/default-range", () => {
	const getMonthQueryRange = vi.fn();

	const makeEvent = () => ({
		method: "GET",
		context: {
			container: {
				resolve: (name: string) => (name === "reportService" ? { getMonthQueryRange } : undefined),
			},
		},
	});

	beforeEach(() => {
		vi.clearAllMocks();
		authorizeRequest.mockResolvedValue({ id: 7 });
		getMonthQueryRange.mockResolvedValue({ StartTime: 1793505600, EndTime: 1796101200 });
	});

	it("delegates current-month lookup to reportService.getMonthQueryRange when month is omitted", async () => {
		getQuery.mockReturnValue({});

		const result = await queryDefaultRangeHandler(makeEvent());

		expect(getMonthQueryRange).toHaveBeenCalledExactlyOnceWith(7, undefined);
		expect(result).toEqual({ StartTime: 1793505600, EndTime: 1796101200 });
	});

	it("passes a parsed YYYY-MM month to reportService.getMonthQueryRange", async () => {
		getQuery.mockReturnValue({ month: "2026-11" });

		await queryDefaultRangeHandler(makeEvent());

		expect(getMonthQueryRange).toHaveBeenCalledExactlyOnceWith(7, { year: 2026, month: 11 });
	});

	it.each([
		["out-of-range month", { month: "2026-13" }],
		["month zero", { month: "2026-00" }],
		["pre-1970 year", { month: "1969-12" }],
		["post-2999 year", { month: "9999-12" }],
		["full ISO date", { month: "2026-11-01" }],
		["repeated month", { month: ["2026-11", "2026-12"] }],
	])("refuses %s with 400", async (_label, query) => {
		getQuery.mockReturnValue(query);

		await expect(queryDefaultRangeHandler(makeEvent())).rejects.toMatchObject({ statusCode: 400 });
		expect(getMonthQueryRange).not.toHaveBeenCalled();
	});
});
