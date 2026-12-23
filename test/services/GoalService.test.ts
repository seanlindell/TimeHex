import { mockDayCacheService } from "~~/test/helpers/dayCache";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { GoalService } from "~~/app/utils/server/services/GoalService";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import {
	mockGoalRepository,
	mockGoalOverrideRepository,
	mockBucketRepository,
	mockEntryRepository,
	mockFlowRepository,
	mockSettingsRepository,
	mockTimezoneService,
	mockTransactionManager,
} from "../helpers/mocks";
import { buildEntryWithBucket, buildFullTimeGoal, buildGoalOverride } from "../helpers/fixtures";
import type { IGoalRepository } from "~~/app/utils/server/repositories/interfaces/IGoalRepository";
import type { IGoalOverrideRepository } from "~~/app/utils/server/repositories/interfaces/IGoalOverrideRepository";
import type { IBucketRepository } from "~~/app/utils/server/repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { Goal as RepositoryGoal } from "~~/shared/types/repository/Goal";
import type { GoalInput } from "~~/app/utils/server/services/interfaces/IGoalService";

describe("GoalService", () => {
	let goalRepository: IGoalRepository;
	let goalOverrideRepository: IGoalOverrideRepository;
	let bucketRepository: IBucketRepository;
	let entryRepository: IEntryRepository;
	let flowRepository: IFlowRepository;
	let settingsRepository: ISettingsRepository;
	let timezoneService: ITimezoneService;
	let transactionManager: ITransactionManager;
	let service: GoalService;

	const NOW_MS = Date.parse("2026-06-10T17:00:00.000Z"); // a Wednesday (weekday 3)
	const NOW_S = Math.floor(NOW_MS / 1000);

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(NOW_MS));
		goalRepository = mockGoalRepository();
		goalOverrideRepository = mockGoalOverrideRepository();
		bucketRepository = mockBucketRepository();
		entryRepository = mockEntryRepository();
		flowRepository = mockFlowRepository();
		settingsRepository = mockSettingsRepository();
		timezoneService = mockTimezoneService();
		transactionManager = mockTransactionManager();
		service = new GoalService({ dayCacheService: mockDayCacheService(), goalRepository, goalOverrideRepository, bucketRepository, entryRepository, flowRepository, settingsRepository, timezoneService, transactionManager });
		// Bucket ownership passes by default; individual tests override to exercise rejection.
		vi.mocked(bucketRepository.getBucketsByIds).mockImplementation(async (bucketIds: number[]) =>
			bucketIds.map((id) => ({ id, name: "Work", code: "WRK", color: "#0f0", user_id: 7, deleted: false })));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	const repoGoal = (overrides: Partial<RepositoryGoal> = {}): RepositoryGoal => ({
		id: 1,
		name: "Goal",
		code: "G",
		color: "#fff",
		user_id: 7,
		favorite: false,
		weight: "1",
		hash: null,
		...overrides,
	});

	describe("getActiveGoalsWithRelations", () => {
		it("uses the unfiltered active-id query when no timestamp is given", async () => {
			vi.mocked(goalRepository.getActiveGoalIds).mockResolvedValue([1, 2]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([]);

			await service.getActiveGoalsWithRelations(7);

			expect(goalRepository.getActiveGoalIds).toHaveBeenCalledWith(7);
			expect(goalRepository.getActiveGoalIdsAt).not.toHaveBeenCalled();
			expect(goalRepository.getGoalsWithRelationsByIds).toHaveBeenCalledWith([1, 2]);
		});

		it("uses the point-in-time query when a timestamp is given", async () => {
			vi.mocked(goalRepository.getActiveGoalIdsAt).mockResolvedValue([3]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([]);

			await service.getActiveGoalsWithRelations(7, 12345);

			expect(goalRepository.getActiveGoalIdsAt).toHaveBeenCalledWith(7, 12345);
			expect(goalRepository.getActiveGoalIds).not.toHaveBeenCalled();
			expect(goalRepository.getGoalsWithRelationsByIds).toHaveBeenCalledWith([3]);
		});
	});

	describe("getProgress", () => {
		beforeEach(() => {
			vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], "America/New_York"));
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);
			vi.mocked(goalRepository.getActiveGoalIds).mockResolvedValue([1]);
		});

		it("marks a goal complete when the summed duration falls within the all-days range", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: NOW_S - 1000, end_time: NOW_S - 1000 + 150 }),
			]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.getProgress(7);

			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({ Status: "complete", Duration: 150, Min: 100, Max: 200, FormattedDuration: "02:30" });
			expect(flowRepository.getCurrentFlow).toHaveBeenCalledTimes(1);
			expect(transactionManager.runReadOnlySnapshot).toHaveBeenCalledTimes(1);
		});

		it("marks a goal over when the summed duration exceeds the maximum", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: NOW_S - 1000, end_time: NOW_S - 1000 + 300 }),
			]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.getProgress(7);

			expect(result[0]!.Status).toBe("over");
			expect(result[0]!.Duration).toBe(300);
		});

		it("marks a goal incomplete when below the minimum", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: NOW_S - 1000, end_time: NOW_S - 1000 + 50 }),
			]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.getProgress(7);

			expect(result[0]!.Status).toBe("incomplete");
		});

		it("uses a goal override's window for today and surfaces it on the view", async () => {
			// 300s would be "over" the goal's [100, 200] range, but today's override
			// widens the window to [100, 400] → complete.
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: NOW_S - 1000, end_time: NOW_S - 1000 + 300 }),
			]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([
				buildGoalOverride({ id: 9, time_goal_id: 1, date: "2026-06-10", minimum: 100, maximum: 400, reason: "Crunch day" }),
			]);

			const result = await service.getProgress(7);

			expect(goalOverrideRepository.getOverridesByGoalIdsAndDate).toHaveBeenCalledWith([1], "2026-06-10");
			expect(result[0]).toMatchObject({
				GoalId: 1,
				Status: "complete",
				Min: 100,
				Max: 400,
				OverrideId: 9,
				OverrideReason: "Crunch day",
			});
		});

		it("includes the running flow's elapsed time in the goal sum", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue({
				id: 99,
				user_id: 7,
				time_bucket_id: 10,
				description: null,
				start_time: NOW_S - 120,
			});
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 60, maximum: 600, time_type: "all_days" }] }),
			]);

			const result = await service.getProgress(7);

			// Flow contributes (now - start) = 120 seconds of bucket-10 time.
			expect(result[0]!.Duration).toBe(120);
			expect(result[0]!.Status).toBe("complete");
		});

		it("flags a goal whose active period began today as added/updated", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], periodStart: NOW_S }),
			]);

			const result = await service.getProgress(7);

			expect(result[0]!.GoalAddedUpdated).toBe(true);
		});

		it("leaves a goal whose period began on an earlier day unflagged", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], periodStart: NOW_S - 86_400 }),
			]);

			const result = await service.getProgress(7);

			expect(result[0]!.GoalAddedUpdated).toBe(false);
		});

		// The bug: an end boundary was computed and then never used — the query
		// asked only for entries ending after the start of today, so an entry
		// logged against a future date counted towards today's progress.
		it("asks for today's entries bounded at both ends, in the account timezone", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([]);

			await service.getProgress(7);

			const today = DateTime.fromMillis(NOW_MS).setZone("America/New_York");
			const dayStart = Math.floor(today.startOf("day").toSeconds());
			const nextDayStart = Math.floor(today.startOf("day").plus({ days: 1 }).toSeconds());

			expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(7, dayStart, nextDayStart);
		});

		it.each([
			["end_time", 3_600],
			["start_time", 0],
			["split_time", 1_800],
		] as const)("files an entry crossing this morning's midnight under the account's %s setting", async (entry_fill_type, expected) => {
			const dayStart = Math.floor(DateTime.fromMillis(NOW_MS).setZone("America/New_York").startOf("day").toSeconds());
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue({ id: 1, user_id: 7, timezone_id: 1, entry_fill_type, goal_percentage_calculation_type: "weight_per_goal" });
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: dayStart - 1_800, end_time: dayStart + 1_800 }),
			]);
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 60, maximum: null, time_type: "all_days" }] }),
			]);

			const result = await service.getProgress(7);

			expect(result[0]!.Duration).toBe(expected);
		});

		// #290 (TST-4): the running timer counts the way it will once it is
		// stopped and banked as an entry ending now, under the account's Entry
		// Day Ownership, so stopping it never changes today's total.
		it.each([
			["end_time", "all of it, since it will end today", 3_600],
			["start_time", "none of it, since it started yesterday", 0],
			["split_time", "only today's part", 0],
		] as const)("counts a flow started an hour before midnight under %s: %s", async (entry_fill_type, _why, beforeMidnight) => {
			const dayStart = Math.floor(
				DateTime.fromMillis(NOW_MS).setZone("America/New_York").startOf("day").toSeconds(),
			);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue({ id: 1, user_id: 7, timezone_id: 1, entry_fill_type, goal_percentage_calculation_type: "weight_per_goal" });
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue({
				id: 99,
				user_id: 7,
				time_bucket_id: 10,
				description: null,
				start_time: dayStart - 3_600,
			});
			vi.mocked(goalRepository.getGoalsWithRelationsByIds).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 60, maximum: 86_400, time_type: "all_days" }] }),
			]);

			const result = await service.getProgress(7);

			const expected = entry_fill_type === "start_time" ? 0 : beforeMidnight + NOW_S - dayStart;
			expect(result[0]!.Duration).toBe(expected);
		});
	});

	describe("getActiveGoals", () => {
		it("maps goals with an active period to service models", async () => {
			vi.mocked(goalRepository.getGoalsWithActivePeriod).mockResolvedValue([repoGoal({ id: 1 }), repoGoal({ id: 2 })]);

			const result = await service.getActiveGoals(7);

			expect(result).toHaveLength(2);
			expect(result[0]).toEqual({
				Id: 1,
				Name: "Goal",
				Code: "G",
				Color: "#fff",
				UserId: 7,
				Favorite: false,
				Weight: "1",
				Hash: null,
			});
		});
	});

	describe("getGoalById", () => {
		it("returns null when no rows are found", async () => {
			vi.mocked(goalRepository.getGoalWithBucketsById).mockResolvedValue([]);

			expect(await service.getGoalById(1, 7)).toBeNull();
		});

		it("collects bucket ids and builds the edit view", async () => {
			vi.mocked(goalRepository.getGoalWithBucketsById).mockResolvedValue([
				{ goal: repoGoal({ weight: "2.5" }), bucket: { id: 10, name: "B", code: "B", color: "#000", user_id: 7, deleted: false } },
				{ goal: repoGoal({ weight: "2.5" }), bucket: { id: 11, name: "C", code: "C", color: "#000", user_id: 7, deleted: false } },
				{ goal: repoGoal({ weight: "2.5" }), bucket: null },
			]);

			const result = await service.getGoalById(1, 7);

			expect(result).toEqual({
				Id: 1,
				Name: "Goal",
				Code: "G",
				Weight: 2.5,
				Color: "#fff",
				UserId: 7,
				Favorite: false,
				Buckets: [10, 11],
			});
		});
	});

	describe("getGoalRanges", () => {
		it("returns an empty array when the goal does not exist", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(null);

			expect(await service.getGoalRanges(1, 7)).toEqual([]);
			expect(goalRepository.getGoalRangesByGoalId).not.toHaveBeenCalled();
		});

		it("returns an empty array when the goal belongs to another user", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ user_id: 999 }));

			expect(await service.getGoalRanges(1, 7)).toEqual([]);
			expect(goalRepository.getGoalRangesByGoalId).not.toHaveBeenCalled();
		});

		it("maps the ranges when the goal is owned", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal());
			vi.mocked(goalRepository.getGoalRangesByGoalId).mockResolvedValue([
				{ id: 5, time_goal_id: 1, minimum: 60, maximum: 120, time_type: "all_days" },
			]);

			const result = await service.getGoalRanges(1, 7);

			expect(result).toEqual([{ Id: 5, TimeGoalId: 1, Minimum: 60, Maximum: 120, TimeType: "all_days" }]);
		});
	});

	const goalInput: GoalInput = {
		name: "New",
		code: "NEW",
		color: "#00ff00",
		weight: 3,
		favorite: true,
		buckets: [10, 11],
		goalRanges: [{ Id: 0, TimeGoalId: 0, Minimum: 60, Maximum: 120, TimeType: "all_days" }],
	};

	// Every rejection create makes, edit has to make too, or the rule is only as
	// strong as whichever endpoint a client happens to call. Both suites run
	// this table.
	const invalidGoalInputs: [string, Partial<GoalInput>, string][] = [
		["a blank name", { name: "   " }, "Name is required."],
		["an over-long name", { name: "N".repeat(256) }, "Name must be 255 characters or fewer."],
		["a one-character code", { code: "N" }, "Code must be 3 or 4 letters or digits, such as WRK."],
		["a punctuated code", { code: "N-W" }, "Code must be 3 or 4 letters or digits, such as WRK."],
		["a five-digit color", { color: "#f4a2b" }, "Color must be a six-digit hex value such as #4f46e5."],
		["a NaN weight", { weight: Number.NaN }, "Weight must be a number."],
		["an infinite weight", { weight: Number.POSITIVE_INFINITY }, "Weight must be a number."],
		["a non-numeric weight", { weight: "heavy" }, "Weight must be a number."],
		["a negative weight", { weight: -1 }, "Weight must be greater than 0."],
		["a zero weight", { weight: 0 }, "Weight must be greater than 0."],
		["an absurd weight", { weight: 1001 }, "Weight must be at most 1000."],
		["a non-boolean favorite", { favorite: "yes" }, "Favorite must be true or false."],
		["buckets that are not a list", { buckets: 10 }, "Buckets must be a list of bucket ids."],
		["ranges that are not a list", { goalRanges: null }, "Goal ranges must be a list."],
		[
			"an unknown day type",
			{ goalRanges: [{ Minimum: 0, Maximum: null, TimeType: "someday" }] },
			"Goal range TimeType must be one of: all_days, monday, tuesday, wednesday, thursday, friday, saturday, sunday, weekdays, weekends.",
		],
		[
			"a negative minimum",
			{ goalRanges: [{ Minimum: -1, Maximum: null, TimeType: "all_days" }] },
			"Minimum must be a whole number of seconds between 0 and 604800.",
		],
		[
			"a maximum beyond a day",
			{ goalRanges: [{ Minimum: null, Maximum: 604801, TimeType: "all_days" }] },
			"Maximum must be a whole number of seconds between 0 and 604800.",
		],
		[
			"a fractional bound",
			{ goalRanges: [{ Minimum: 1.5, Maximum: null, TimeType: "all_days" }] },
			"Minimum must be a whole number of seconds between 0 and 604800.",
		],
		[
			"an inverted range",
			{ goalRanges: [{ Minimum: 120, Maximum: 60, TimeType: "all_days" }] },
			"Minimum must not exceed maximum.",
		],
	];

	const archivedError = "The bucket \"Bucket 11\" was deleted, perhaps on another device. Restore it before adding it to a goal.";

	/** Every requested bucket is the user's, and the ones in `archivedIds` are archived. */
	function archive(...archivedIds: number[]) {
		vi.mocked(bucketRepository.getBucketsByIds).mockImplementation(async (bucketIds: number[]) =>
			bucketIds.map((id) => ({ id, name: `Bucket ${id}`, code: "WRK", color: "#0f0", user_id: 7, deleted: archivedIds.includes(id) })));
	}

	/** Goal 1 as stored, linked to these buckets. */
	function storeGoalLinkedTo(...bucketIds: number[]) {
		vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal());
		vi.mocked(goalRepository.getGoalWithBucketsById).mockResolvedValue(
			bucketIds.map((id) => ({ goal: repoGoal(), bucket: { id, name: `Bucket ${id}`, code: "WRK", color: "#0f0", user_id: 7, deleted: false } })));
		vi.mocked(goalRepository.createGoal).mockResolvedValue(60);
	}

	describe("createGoal", () => {
		it("rejects the goal when some requested buckets do not belong to the user", async () => {
			vi.mocked(bucketRepository.getBucketsByIds).mockResolvedValue([]); // requested [10, 11] but none resolved

			expect(await service.createGoal(7, goalInput)).toEqual({
				success: false,
				error: "One or more of the selected buckets don't exist.",
			});
			expect(bucketRepository.getBucketsByIds).toHaveBeenCalledWith([10, 11], 7);
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
		});

		it("rejects an archived bucket by name (#318)", async () => {
			archive(11);

			expect(await service.createGoal(7, goalInput)).toEqual({ success: false, error: archivedError });
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
		});

		it("creates the goal, its buckets, ranges, and an open period", async () => {
			vi.mocked(goalRepository.createGoal).mockResolvedValue(50);

			const result = await service.createGoal(7, goalInput);

			expect(result).toEqual({ success: true, error: null });
			expect(goalRepository.createGoal).toHaveBeenCalledWith({
				user_id: 7,
				name: "New",
				code: "NEW",
				color: "#00ff00",
				weight: "3",
				favorite: true,
			});
			expect(goalRepository.createGoalBuckets).toHaveBeenCalledWith(50, [10, 11]);
			expect(goalRepository.createGoalRanges).toHaveBeenCalledWith(50, [
				{ minimum: 60, maximum: 120, time_type: "all_days" },
			]);
			expect(goalRepository.createGoalPeriod).toHaveBeenCalledWith({
				time_goal_id: 50,
				user_id: 7,
				start_time: NOW_S,
				end_time: null,
			});
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
		});

		it.each(invalidGoalInputs)("rejects %s with a message naming the field", async (_label, overrides, error) => {
			expect(await service.createGoal(7, { ...goalInput, ...overrides })).toEqual({ success: false, error });
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
			expect(transactionManager.run).not.toHaveBeenCalled();
		});

		it("trims the name, upper-cases the code and expands shorthand color", async () => {
			vi.mocked(goalRepository.createGoal).mockResolvedValue(50);

			expect(await service.createGoal(7, { ...goalInput, name: " New ", code: "new", color: "#0f0" })).toEqual({
				success: true,
				error: null,
			});
			expect(goalRepository.createGoal).toHaveBeenCalledWith(
				expect.objectContaining({ name: "New", code: "NEW", color: "#00ff00" }),
			);
		});
	});

	describe("updateGoal", () => {
		beforeEach(() => {
			// The submitted id is the live version by default (one period closed);
			// staleness tests override with 0.
			vi.mocked(goalRepository.endGoalPeriods).mockResolvedValue(1);
		});

		it("rejects a missing goal", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(null);

			expect(await service.updateGoal(7, 1, goalInput)).toEqual({ success: false, error: "Goal not found or not authorized." });
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
			expect(goalRepository.endGoalPeriods).not.toHaveBeenCalled();
		});

		it.each(invalidGoalInputs)("rejects %s exactly as create does", async (_label, overrides, error) => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal());

			expect(await service.updateGoal(7, 1, { ...goalInput, ...overrides })).toEqual({ success: false, error });
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
			expect(goalRepository.endGoalPeriods).not.toHaveBeenCalled();
		});

		// Rows written before the check are not rewritten, so editing one has to
		// keep working even though its stored code and color would be refused
		// today. The version this writes carries them forward unchanged.
		it("accepts the goal's own code and color back unchanged", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ code: "G", color: "#f4a2b" }));
			vi.mocked(goalRepository.createGoal).mockResolvedValue(60);

			expect(await service.updateGoal(7, 1, { ...goalInput, code: "G", color: "#f4a2b" })).toEqual({ success: true, error: null });
			expect(goalRepository.createGoal).toHaveBeenCalledWith(expect.objectContaining({ code: "G", color: "#f4a2b" }));
		});

		it("rejects the edit when some requested buckets do not belong to the user", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal());
			vi.mocked(bucketRepository.getBucketsByIds).mockResolvedValue([]); // requested [10, 11] but none resolved

			expect(await service.updateGoal(7, 1, goalInput)).toEqual({
				success: false,
				error: "One or more of the selected buckets don't exist.",
			});
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
			expect(goalRepository.endGoalPeriods).not.toHaveBeenCalled();
		});

		it("rejects adding an archived bucket (#318)", async () => {
			storeGoalLinkedTo(10);
			archive(11);

			expect(await service.updateGoal(7, 1, goalInput)).toEqual({ success: false, error: archivedError });
			expect(goalRepository.endGoalPeriods).not.toHaveBeenCalled();
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
		});

		it("rejects swapping a linked archived bucket for another archived one (#318)", async () => {
			storeGoalLinkedTo(10);
			archive(10, 11);

			expect(await service.updateGoal(7, 1, { ...goalInput, buckets: [11] })).toEqual({ success: false, error: archivedError });
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
		});

		it("keeps an archived bucket the goal already links to (#318)", async () => {
			storeGoalLinkedTo(11);
			archive(11);

			expect(await service.updateGoal(7, 1, goalInput)).toEqual({ success: true, error: null });
			expect(goalRepository.createGoalBuckets).toHaveBeenCalledWith(60, [10, 11]);
		});

		it("rejects a goal that belongs to another user", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ user_id: 999 }));

			expect(await service.updateGoal(7, 1, goalInput)).toEqual({ success: false, error: "Goal not found or not authorized." });
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
			expect(goalRepository.endGoalPeriods).not.toHaveBeenCalled();
		});

		it("rejects a stale id — closing a superseded version's period matches nothing", async () => {
			// The goal row is still queryable (past days report against it), but
			// another client already replaced it, so editing it would fork the goal.
			// The same path covers the loser of two concurrent edits: its update
			// serializes behind the winner's and then matches no open period.
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 1 }));
			vi.mocked(goalRepository.endGoalPeriods).mockResolvedValue(0);

			const result = await service.updateGoal(7, 1, goalInput);

			expect(result).toEqual({ success: false, error: "This goal was changed somewhere else. Reload and try again." });
			expect(goalRepository.endGoalPeriods).toHaveBeenCalledWith(1, NOW_S);
			// Nothing is written once the claim fails — no second live version.
			expect(goalRepository.createGoal).not.toHaveBeenCalled();
			expect(goalRepository.createGoalPeriod).not.toHaveBeenCalled();
		});

		it("ends the old period and re-creates the goal as a new version", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 1 }));
			vi.mocked(goalRepository.createGoal).mockResolvedValue(60);

			const result = await service.updateGoal(7, 1, goalInput);

			expect(result).toEqual({ success: true, error: null });
			expect(goalRepository.endGoalPeriods).toHaveBeenCalledWith(1, NOW_S);
			expect(goalRepository.createGoal).toHaveBeenCalledTimes(1);
			expect(goalRepository.createGoalBuckets).toHaveBeenCalledWith(60, [10, 11]);
			expect(goalRepository.createGoalRanges).toHaveBeenCalledWith(60, [{ minimum: 60, maximum: 120, time_type: "all_days" }]);
			expect(goalRepository.createGoalPeriod).toHaveBeenCalledWith({
				time_goal_id: 60,
				user_id: 7,
				start_time: NOW_S,
				end_time: null,
			});
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
		});

		it("moves the overrides for the edit's own day and later onto the new version (COR-10)", async () => {
			// 17:00 UTC is 13:00 in New York: the new version scores 2026-06-10
			// and every day after, so their overrides go with it.
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 1 }));
			vi.mocked(goalRepository.createGoal).mockResolvedValue(60);

			await service.updateGoal(7, 1, goalInput);

			expect(goalOverrideRepository.moveOverridesFromDate).toHaveBeenCalledWith(1, 60, "2026-06-10");
		});

		it("closes the old version and opens the new one at the same instant (COR-7)", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 1 }));
			vi.mocked(goalRepository.createGoal).mockResolvedValue(60);
			// The clock moves on while the old period is being closed.
			vi.mocked(goalRepository.endGoalPeriods).mockImplementation(async () => {
				vi.setSystemTime(new Date(NOW_MS + 1000));
				return 1;
			});

			await service.updateGoal(7, 1, goalInput);

			expect(goalRepository.endGoalPeriods).toHaveBeenCalledWith(1, NOW_S);
			expect(goalRepository.createGoalPeriod).toHaveBeenCalledWith(expect.objectContaining({ start_time: NOW_S }));
		});

		it("moves no overrides when the edit loses to a concurrent one", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 1 }));
			vi.mocked(goalRepository.endGoalPeriods).mockResolvedValue(0);

			await service.updateGoal(7, 1, goalInput);

			expect(goalOverrideRepository.moveOverridesFromDate).not.toHaveBeenCalled();
		});

		it("does not open a transaction when validation fails", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(null);

			expect(await service.updateGoal(7, 1, goalInput)).toEqual({ success: false, error: "Goal not found or not authorized." });
			expect(transactionManager.run).not.toHaveBeenCalled();
		});
	});

	describe("deleteGoal", () => {
		it("returns a failure when the goal belongs to another user", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ user_id: 999 }));

			expect(await service.deleteGoal(1, 7)).toEqual({
				success: false,
				error: "Goal not found or not authorized.",
			});
			expect(goalRepository.endGoalPeriods).not.toHaveBeenCalled();
		});

		it("ends the goal's periods when owned by the user", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 1, user_id: 7 }));
			vi.mocked(goalRepository.endGoalPeriods).mockResolvedValue(1);

			const result = await service.deleteGoal(1, 7);

			expect(result).toEqual({ success: true, error: null });
			expect(goalRepository.endGoalPeriods).toHaveBeenCalledWith(1, NOW_S);
		});

		it("returns a failure without ending periods when the goal row does not exist", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(null);

			const result = await service.deleteGoal(1, 7);

			expect(result).toEqual({
				success: false,
				error: "Goal not found or not authorized.",
			});
			expect(goalRepository.endGoalPeriods).not.toHaveBeenCalled();
		});

		it("returns the stale-version message when the goal already has no open periods to end", async () => {
			vi.mocked(goalRepository.getGoalByIdUnscoped).mockResolvedValue(repoGoal({ id: 1, user_id: 7 }));
			vi.mocked(goalRepository.endGoalPeriods).mockResolvedValue(0);

			const result = await service.deleteGoal(1, 7);

			expect(result).toEqual({
				success: false,
				error: "This goal was changed somewhere else. Reload and try again.",
			});
			expect(goalRepository.endGoalPeriods).toHaveBeenCalledWith(1, NOW_S);
		});
	});
});
