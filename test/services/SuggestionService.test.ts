import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateTime } from "luxon";
import { SuggestionService } from "~~/app/utils/server/services/SuggestionService";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import { mockTransactionManager, mockBucketRepository, mockEntryRepository, mockFlowRepository, mockGoalOverrideRepository, mockGoalService, mockSettingsRepository, mockTimezoneService } from "../helpers/mocks";
import { buildEntryWithBucket, buildFullTimeGoal, buildGoalOverride } from "../helpers/fixtures";
import { parseWhatNextMinutes } from "~~/shared/utils/whatNextMinutes";

const USER = 7;
const NOW = "2026-06-10T16:00:00Z"; // Wednesday noon in New York.
const DAY_START = 1781064000; // 2026-06-10 00:00 in New York.
const goal = (id = 1, bucketIds = [10], minimum = 3600, maximum: number | null = null, weight = "1") =>
	buildFullTimeGoal({ id, bucketIds, weight, ranges: [{ minimum, maximum, time_type: "all_days" }] });

function setup() {
	const deps = {
		transactionManager: mockTransactionManager(),
		goalService: mockGoalService(),
		settingsRepository: mockSettingsRepository(),
		entryRepository: mockEntryRepository(),
		flowRepository: mockFlowRepository(),
		goalOverrideRepository: mockGoalOverrideRepository(),
		bucketRepository: mockBucketRepository(),
		timezoneService: mockTimezoneService(),
	};
	vi.mocked(deps.timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], "America/New_York"));
	vi.mocked(deps.settingsRepository.getSettingsByUserId).mockResolvedValue({
		id: 1, user_id: USER, timezone_id: 1, entry_fill_type: "end_time", goal_percentage_calculation_type: "weight_per_goal",
	});
	vi.mocked(deps.entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
	vi.mocked(deps.goalService.getActiveGoalsWithRelations).mockResolvedValue([goal()]);
	vi.mocked(deps.goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([]);
	vi.mocked(deps.flowRepository.getCurrentFlow).mockResolvedValue(undefined);
	vi.mocked(deps.bucketRepository.getActiveBuckets).mockResolvedValue([10, 20, 30].map(id => ({
		id, user_id: USER, name: `Bucket ${id}`, code: `B${id}`, color: "#fff", deleted: false,
	})));
	return { ...deps, service: new SuggestionService(deps) };
}

describe("SuggestionService", () => {
	beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(NOW)); });
	afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

	it("ranks a weighted gain, leaves unrelated buckets at zero and reports goal effects", async () => {
		const d = setup();
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([goal(1, [10], 3600, null, "3"), goal(2, [20])]);
		const result = await d.service.getWhatNext(USER, 30);
		expect(result).toMatchObject({ WindowSeconds: 1800, EndsAtMidnight: false });
		expect(result.CurrentPercentage).toBe(0);
		expect(result.Suggestions.map(x => [x.BucketId, x.Gain])).toEqual([[10, 37.5], [20, 12.5], [30, 0]]);
		expect(result.Goals[0]).toMatchObject({ RemainingToMinimum: 3600, MinimumReachableToday: true });
		expect(result.Suggestions[0]!.Goals[0]).toMatchObject({ Gain: 37.5, DurationAfter: 1800, RemainingToMinimumAfter: 1800 });
		expect(d.goalService.getActiveGoalsWithRelations).toHaveBeenCalledWith(USER, DateTime.fromISO(NOW).setZone("America/New_York").endOf("day").toUnixInteger());
		expect(d.goalOverrideRepository.getOverridesByGoalIdsAndDate).toHaveBeenCalledWith([1, 2], "2026-06-10");
		expect(d.entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(USER, DAY_START, DAY_START + 86400);
	});

	it("uses minimum-weighted minutes rather than counting goals", async () => {
		const d = setup();
		vi.mocked(d.settingsRepository.getSettingsByUserId).mockResolvedValue({ id: 1, user_id: USER, timezone_id: 1, entry_fill_type: "end_time", goal_percentage_calculation_type: "weight_per_minute" });
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([goal(1, [10], 3600), goal(2, [20], 7200)]);
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.Suggestions.map(x => x.Gain)).toEqual([16.67, 16.67, 0]);
	});

	it("adds all goals fed by a shared bucket, with contributions summing to its gain", async () => {
		const d = setup();
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([goal(1, [10, 20]), goal(2, [10])]);
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.Suggestions[0]).toMatchObject({ BucketId: 10, Gain: 50 });
		expect(r.Suggestions[0]!.Goals.map(x => x.Gain)).toEqual([25, 25]);
	});

	it("returns stable zero gains without goals or buckets", async () => {
		const d = setup();
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([]);
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.Goals).toEqual([]);
		expect(r.Suggestions.map(x => x.Gain)).toEqual([0, 0, 0]);
		vi.mocked(d.bucketRepository.getActiveBuckets).mockResolvedValue([]);
		expect((await d.service.getWhatNext(USER, 30)).Suggestions).toEqual([]);
	});

	it.each([1800, 3600, 4500])("never promises gain for met goals (duration %i)", async duration => {
		const d = setup();
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([goal(1, [10], 1800, 3600)]);
		vi.mocked(d.entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: DAY_START, end_time: DAY_START + duration })]);
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.Suggestions.find(x => x.BucketId === 10)!.Gain).toBeLessThanOrEqual(0);
		expect(r.CurrentPercentage).toBe(duration > 3600 ? -25 : 100);
		if (duration >= 3600) {
			expect(r.Goals[0]!.RoomBeforeMaximum).toBe(0);
			expect(r.Suggestions.at(-1)!.Goals[0]!.OverMaximumAfter).toBe(true);
		}
	});

	it("does not reward crossing the maximum even from below the minimum", async () => {
		const d = setup();
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([goal(1, [10], 600, 900)]);
		expect((await d.service.getWhatNext(USER, 30)).Suggestions.at(-1)).toMatchObject({ BucketId: 10, Gain: -100 });
	});

	it("includes elapsed flow once and uses the running bucket to break ties", async () => {
		const d = setup();
		vi.mocked(d.flowRepository.getCurrentFlow).mockResolvedValue({ id: 1, user_id: USER, time_bucket_id: 10, description: null, start_time: Date.parse(NOW) / 1000 - 1800 });
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.CurrentPercentage).toBe(50);
		expect(r.Suggestions[0]).toMatchObject({ IsRunning: true, Gain: 50, Percentage: 100 });
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([]);
		vi.mocked(d.flowRepository.getCurrentFlow).mockResolvedValue({ id: 1, user_id: USER, time_bucket_id: 20, description: null, start_time: Date.parse(NOW) / 1000 });
		expect((await d.service.getWhatNext(USER, 30)).Suggestions[0]!.BucketId).toBe(20);
	});

	it("banks the whole overnight flow in today's end-time-based percentage", async () => {
		const d = setup();
		vi.setSystemTime(new Date("2026-06-11T04:15:00Z"));
		vi.mocked(d.flowRepository.getCurrentFlow).mockResolvedValue({ id: 1, user_id: USER, time_bucket_id: 10, description: null, start_time: Date.parse("2026-06-11T03:45:00Z") / 1000 });
		expect((await d.service.getWhatNext(USER, 30)).CurrentPercentage).toBe(50);
	});

	it.each([
		// end_time: banked now, the whole flow is today's; keeping it going adds 30 minutes.
		["end_time", 50, 50],
		// start_time: it started yesterday, so neither it nor its continuation is today's.
		["start_time", 0, 0],
		// split_time: today owns its 15 minutes since midnight, then the next 30.
		["split_time", 25, 50],
	] as const)("counts an overnight flow by the account's day ownership (%s)", async (entry_fill_type, current, gain) => {
		const d = setup();
		vi.setSystemTime(new Date("2026-06-11T04:15:00Z"));
		vi.mocked(d.settingsRepository.getSettingsByUserId).mockResolvedValue({ id: 1, user_id: USER, timezone_id: 1, entry_fill_type, goal_percentage_calculation_type: "weight_per_goal" });
		vi.mocked(d.flowRepository.getCurrentFlow).mockResolvedValue({ id: 1, user_id: USER, time_bucket_id: 10, description: null, start_time: Date.parse("2026-06-11T03:45:00Z") / 1000 });
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.CurrentPercentage).toBe(current);
		expect(r.Suggestions.find(x => x.BucketId === 10)!.Gain).toBe(gain);
	});

	it("counts only the part of an entry today owns under split_time", async () => {
		const d = setup();
		vi.mocked(d.settingsRepository.getSettingsByUserId).mockResolvedValue({ id: 1, user_id: USER, timezone_id: 1, entry_fill_type: "split_time", goal_percentage_calculation_type: "weight_per_goal" });
		vi.mocked(d.entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
			buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: DAY_START - 1800, end_time: DAY_START + 900 }),
		]);
		expect((await d.service.getWhatNext(USER, 30)).Goals[0]!.Duration).toBe(900);
	});

	it("truncates at account midnight and marks an unreachable minimum", async () => {
		const d = setup();
		vi.setSystemTime(new Date("2026-06-11T03:50:00Z"));
		const r = await d.service.getWhatNext(USER, 30);
		expect(r).toMatchObject({ WindowSeconds: 600, EndsAtMidnight: true, SecondsLeftToday: 600 });
		expect(r.Goals[0]!.MinimumReachableToday).toBe(false);
		expect(r.Suggestions[0]!.Gain).toBe(16.67);
	});

	it.each(["2026-03-08T06:30:00Z", "2026-11-01T05:30:00Z"])("uses actual seconds until midnight across DST (%s)", async now => {
		const d = setup();
		vi.setSystemTime(new Date(now));
		const r = await d.service.getWhatNext(USER, 720);
		const local = DateTime.fromISO(now).setZone("America/New_York");
		expect(r.SecondsLeftToday).toBe(local.plus({ days: 1 }).startOf("day").toSeconds() - local.toSeconds());
	});

	it("ends a skipped-midnight day at the next day's 00:00 (#265)", async () => {
		const d = setup();
		vi.mocked(d.timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], "America/Santiago"));
		// 2026-09-06 23:45 -03 = 2026-09-07T02:45:00Z: 15 minutes until Sep 7 00:00 -03.
		vi.setSystemTime(new Date("2026-09-07T02:45:00Z"));
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.SecondsLeftToday).toBe(900);
		expect(r.WindowSeconds).toBe(900);
		expect(r.EndsAtMidnight).toBe(true);
	});

	it("uses weekday ranges and an override replaces both bounds", async () => {
		const d = setup();
		const g = goal();
		g.timeGoalRanges = [{ id: 1, time_goal_id: 1, time_type: "weekdays", minimum: 7200, maximum: null }, { id: 2, time_goal_id: 1, time_type: "weekends", minimum: 1800, maximum: null }];
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([g]);
		expect((await d.service.getWhatNext(USER, 30)).Suggestions[0]!.Gain).toBe(25);
		vi.setSystemTime(new Date("2026-06-13T16:00:00Z"));
		expect((await d.service.getWhatNext(USER, 30)).Suggestions[0]!.Gain).toBe(100);
		vi.mocked(d.goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([buildGoalOverride({ minimum: 3600, maximum: 900 })]);
		expect((await d.service.getWhatNext(USER, 30)).Suggestions.at(-1)!.Gain).toBe(-100);
	});

	it("resolves each individual weekday", async () => {
		const d = setup();
		const g = goal();
		const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
		g.timeGoalRanges = weekdays.map((time_type, i) => ({ id: i, time_goal_id: 1, time_type, minimum: (i + 1) * 1800, maximum: null }));
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([g]);
		expect((await d.service.getWhatNext(USER, 30)).Suggestions[0]!.Gain).toBe(33.33);
	});

	it("keeps zero-weight and absent settings responses finite", async () => {
		const d = setup();
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([goal(1, [10], 3600, null, "0")]);
		expect((await d.service.getWhatNext(USER, 30)).Suggestions[0]!.Gain).toBe(0);
		vi.mocked(d.settingsRepository.getSettingsByUserId).mockResolvedValue(null);
		expect((await d.service.getWhatNext(USER, 30)).CalculationType).toBe(null);
	});

	it.each(["weight_per_goal", "weight_per_minute"] as const)("handles goals with only a maximum and no minimum (%s)", async calculationType => {
		const d = setup();
		vi.mocked(d.settingsRepository.getSettingsByUserId).mockResolvedValue({ id: 1, user_id: USER, timezone_id: 1, entry_fill_type: "end_time", goal_percentage_calculation_type: calculationType });
		const g = goal();
		g.timeGoalRanges = [{ id: 1, time_goal_id: 1, minimum: null, maximum: 600, time_type: "all_days" }];
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([g]);
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.Goals[0]!.RemainingToMinimum).toBe(null);
		expect(r.Suggestions.find(x => x.BucketId === 10)!.Gain).toBeLessThanOrEqual(0);
		expect(r.Suggestions.at(-1)!.BucketId).toBe(10);
	});

	it("caps at the minimum with no maximum, and exposes the room before a maximum", async () => {
		const d = setup();
		vi.mocked(d.goalService.getActiveGoalsWithRelations).mockResolvedValue([goal(1, [10], 900), goal(2, [20], 900, 1800)]);
		const r = await d.service.getWhatNext(USER, 30);
		expect(r.Suggestions[0]!.Gain).toBe(50);
		expect(r.Goals.map(x => x.RoomBeforeMaximum)).toEqual([null, 1800]);
	});

	it("does not mutate repository entries while adding the running flow", async () => {
		const d = setup();
		const entries = [buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: DAY_START, end_time: DAY_START + 900 })];
		vi.mocked(d.entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue(entries);
		await d.service.getWhatNext(USER, 30);
		await d.service.getWhatNext(USER, 30);
		expect(entries).toHaveLength(1);
	});
});

describe("what-next minutes", () => {
	it.each([[undefined, 30], ["abc", 30], ["30.5", 30], ["-5", 1], ["0", 1], ["900", 720], ["60", 60], [["60"], 30]])("parses %j as %i", (input, expected) => {
		expect(parseWhatNextMinutes(input)).toBe(expected);
	});
});
