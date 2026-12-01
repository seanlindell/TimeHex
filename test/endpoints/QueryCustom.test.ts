import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EntrySearchInput } from "~~/app/utils/server/services/interfaces/IEntryService";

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
		["fractional start", { start: "1700000000.5", end: "1700003600" }],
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
});
