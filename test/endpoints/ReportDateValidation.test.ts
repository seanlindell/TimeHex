import { Settings, type DateTime } from "luxon";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authorizeRequest = vi.fn();
const getQuery = vi.fn();

vi.mock("~/utils/authorizeRequest", () => ({ default: authorizeRequest }));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineRouteMeta", () => undefined);
vi.stubGlobal("getQuery", getQuery);

const daysHandler = (await import("~~/server/api/record/days.get")).default as unknown as (
	event: unknown,
) => Promise<unknown[]>;
const dayHandler = (await import("~~/server/api/record/[day].get")).default as unknown as (
	event: unknown,
) => Promise<unknown>;
const totalsHandler = (await import("~~/server/api/bucket/totals.get")).default as unknown as (
	event: unknown,
) => Promise<unknown[]>;
const heatmapHandler = (await import("~~/server/api/entry/heatmap.get")).default as unknown as (
	event: unknown,
) => Promise<{ Buckets: unknown[] }>;

const dayRecordService = { getDayRecord: vi.fn(), getDayRecordsForRange: vi.fn() };
const reportService = { getBucketTotals: vi.fn(), getHourlyHeatmap: vi.fn() };

const event = {
	context: {
		container: {
			resolve: (name: string) => ({ dayRecordService, reportService })[name as "dayRecordService" | "reportService"],
		},
	},
};

describe("report endpoint date validation", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		authorizeRequest.mockResolvedValue({ id: 7 });
		getQuery.mockReturnValue({ startDate: "null", endDate: "null" });
	});

	it("does not call the day record service for invalid dates", async () => {
		expect(await daysHandler(event)).toEqual([]);
		expect(dayRecordService.getDayRecordsForRange).not.toHaveBeenCalled();
	});

	it("does not look up timezones for invalid bucket-total dates", async () => {
		expect(await totalsHandler(event)).toEqual([]);
		expect(reportService.getBucketTotals).not.toHaveBeenCalled();
	});

	it("does not look up timezones for invalid heatmap dates", async () => {
		expect((await heatmapHandler(event)).Buckets).toEqual([]);
		expect(reportService.getHourlyHeatmap).not.toHaveBeenCalled();
	});

	it("TZ-6: the single-day record preserves the date label even if the server timezone skipped it", async () => {
		const previousZone = Settings.defaultZone;
		Settings.defaultZone = "Pacific/Apia";
		dayRecordService.getDayRecord.mockImplementation((_userId: number, date: DateTime) => date.toISODate());
		try {
			const dayEvent = { context: { ...event.context, params: { day: "2011-12-30" } } };
			expect(await dayHandler(dayEvent)).toBe("2011-12-30");
		} finally {
			Settings.defaultZone = previousZone;
		}
	});

	it("allows valid dates through to the report services", async () => {
		getQuery.mockReturnValue({ startDate: "2026-09-01", endDate: "2026-09-30" });
		dayRecordService.getDayRecordsForRange.mockResolvedValue([{ totalPercentage: 100 }]);
		reportService.getBucketTotals.mockResolvedValue([{ Name: "Work" }]);

		expect(await daysHandler(event)).toEqual([{ totalPercentage: 100 }]);
		expect(dayRecordService.getDayRecordsForRange).toHaveBeenCalledWith(7, "2026-09-01", "2026-09-30");
		expect(await totalsHandler(event)).toEqual([{ Name: "Work" }]);
		expect(reportService.getBucketTotals).toHaveBeenCalledOnce();

		reportService.getHourlyHeatmap.mockResolvedValue({ Buckets: [{ Name: "Work" }] });
		expect((await heatmapHandler(event)).Buckets).toEqual([{ Name: "Work" }]);
		expect(reportService.getHourlyHeatmap).toHaveBeenCalledOnce();
	});
});
