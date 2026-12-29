import { describe, it, expect, beforeEach, vi } from "vitest";
import { BucketService } from "~~/app/utils/server/services/BucketService";
import { mockBucketRepository, mockEntryRepository, mockFlowRepository, mockGoalRepository, mockTagRepository, mockDayRecordRepository, mockTransactionManager, mockTimezoneService, mockSettingsRepository, mockPushService } from "../helpers/mocks";
import { buildEntryWithBucket } from "../helpers/fixtures";
import type { IPushService } from "~~/app/utils/server/services/interfaces/IPushService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import type { IBucketRepository } from "~~/app/utils/server/repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { IGoalRepository } from "~~/app/utils/server/repositories/interfaces/IGoalRepository";
import type { ITagRepository } from "~~/app/utils/server/repositories/interfaces/ITagRepository";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import type { Bucket as RepositoryBucket } from "~~/shared/types/repository/Bucket";
import type { Flow } from "~~/shared/types/repository/Flow";

describe("BucketService", () => {
	let bucketRepository: IBucketRepository;
	let entryRepository: IEntryRepository;
	let flowRepository: IFlowRepository;
	let goalRepository: IGoalRepository;
	let tagRepository: ITagRepository;
	let dayRecordRepository: IDayRecordRepository;
	let settingsRepository: ISettingsRepository;
	let pushService: IPushService;
	let service: BucketService;

	beforeEach(() => {
		bucketRepository = mockBucketRepository();
		entryRepository = mockEntryRepository();
		flowRepository = mockFlowRepository();
		goalRepository = mockGoalRepository();
		tagRepository = mockTagRepository();
		dayRecordRepository = mockDayRecordRepository();
		settingsRepository = mockSettingsRepository();
		pushService = mockPushService();
		service = new BucketService({ dayCacheService: new DayCacheService({ transactionManager: mockTransactionManager(), dayRecordRepository, timezoneService: mockTimezoneService() }),
			bucketRepository,
			entryRepository,
			flowRepository,
			goalRepository,
			tagRepository,
			settingsRepository,
			pushService,
			transactionManager: mockTransactionManager(),
		});
		vi.mocked(entryRepository.getBucketTotalsWithinRange).mockResolvedValue([]);
		vi.mocked(entryRepository.getEntriesWithBucketCrossingRange).mockResolvedValue([]);
	});

	const repoBucket = (id: number, userId = 7): RepositoryBucket => ({
		id,
		name: `Bucket ${id}`,
		code: `B${id}`,
		color: "#abc",
		user_id: userId,
		deleted: false,
	});

	describe("getBucketTotals", () => {
		it("maps entry-repository totals to view models", async () => {
			vi.mocked(entryRepository.getBucketTotalsWithinRange).mockResolvedValue([
				{ time_bucket_id: 1, name: "Work", code: "W", color: "#f00", totalDuration: 3600 },
			]);

			const result = await service.getBucketTotals(7, 100, 200);

			expect(result).toEqual([
				{ TimeBucketId: 1, Name: "Work", Code: "W", Color: "#f00", TotalDuration: 3600 },
			]);
			expect(entryRepository.getBucketTotalsWithinRange).toHaveBeenCalledWith(7, 100, 200);
			expect(entryRepository.getEntriesWithBucketCrossingRange).toHaveBeenCalledWith(7, 100, 200);
			// Nothing crosses the range's edges, so the setting is not needed.
			expect(settingsRepository.getSettingsByUserId).not.toHaveBeenCalled();
		});

		// An entry crossing an edge of the range counts by the account's Entry
		// Day Ownership setting: 150-250 is 50 seconds inside [100, 200), and
		// 50-120 is 20 seconds inside it.
		it.each([
			["end_time", 3600 + 70, 0],
			["start_time", 3600, 100],
			["split_time", 3600 + 20, 50],
		] as const)("adds the share of entries crossing the range's edges under %s", async (entry_fill_type, work, play) => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue({ id: 1, user_id: 7, timezone_id: 1, entry_fill_type, goal_percentage_calculation_type: "weight_per_goal" });
			vi.mocked(entryRepository.getBucketTotalsWithinRange).mockResolvedValue([
				{ time_bucket_id: 1, name: "Work", code: "W", color: "#f00", totalDuration: 3600 },
			]);
			vi.mocked(entryRepository.getEntriesWithBucketCrossingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: 50, end_time: 120, time_bucket_id: 1, time_bucket_code: "W" }),
				buildEntryWithBucket({ id: 2, start_time: 150, end_time: 250, time_bucket_id: 2, time_bucket_name: "Play", time_bucket_code: "A", time_bucket_color: "#0f0" }),
			]);

			const result = await service.getBucketTotals(7, 100, 200);

			expect(result.find((total) => total.TimeBucketId === 1)?.TotalDuration).toBe(work);
			expect(result.find((total) => total.TimeBucketId === 2)?.TotalDuration ?? 0).toBe(play);
			// Ordered by code, as the SQL orders the rest.
			if (play > 0) expect(result.map((total) => total.Code)).toEqual(["A", "W"]);
		});
	});

	describe("getActiveBuckets", () => {
		it("maps active buckets to service models", async () => {
			vi.mocked(bucketRepository.getActiveBuckets).mockResolvedValue([repoBucket(1), repoBucket(2)]);

			const result = await service.getActiveBuckets(7);

			expect(result).toEqual([
				{ Id: 1, Name: "Bucket 1", Code: "B1", Color: "#abc", UserId: 7, Deleted: false },
				{ Id: 2, Name: "Bucket 2", Code: "B2", Color: "#abc", UserId: 7, Deleted: false },
			]);
			expect(bucketRepository.getActiveBuckets).toHaveBeenCalledTimes(1);
		});
	});

	describe("getDeletedBuckets", () => {
		it("maps deleted buckets to service models", async () => {
			vi.mocked(bucketRepository.getDeletedBuckets).mockResolvedValue([{ ...repoBucket(3), deleted: true }]);

			const result = await service.getDeletedBuckets(7);

			expect(result).toEqual([{ Id: 3, Name: "Bucket 3", Code: "B3", Color: "#abc", UserId: 7, Deleted: true }]);
			expect(bucketRepository.getDeletedBuckets).toHaveBeenCalledTimes(1);
		});
	});

	describe("getBucketById", () => {
		it("returns null when the bucket is not found", async () => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect(await service.getBucketById(1, 7)).toBeNull();
		});

		it("maps the bucket when found", async () => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(repoBucket(1));

			expect(await service.getBucketById(1, 7)).toEqual({
				Id: 1,
				Name: "Bucket 1",
				Code: "B1",
				Color: "#abc",
				UserId: 7,
				Deleted: false,
			});
		});
	});

	describe("createBucket", () => {
		it("forwards fields to the repository and returns its result", async () => {
			vi.mocked(bucketRepository.createBucket).mockResolvedValue(true);

			const result = await service.createBucket(7, "Work", "WRK", "#ff0000");

			expect(result).toEqual({ success: true, error: null });
			expect(bucketRepository.createBucket).toHaveBeenCalledWith({ name: "Work", code: "WRK", color: "#ff0000", user_id: 7 });
		});

		// The write the issue was filed over: an empty name, a one-character
		// lower-case code and a five-digit color all went in over the API.
		it.each([
			["", "WRK", "#ff0000", "Name is required."],
			["   ", "WRK", "#ff0000", "Name is required."],
			["W".repeat(256), "WRK", "#ff0000", "Name must be 255 characters or fewer."],
			["Work", "", "#ff0000", "Code is required."],
			["Work", "W", "#ff0000", "Code must be 3 or 4 letters or digits, such as WRK."],
			["Work", "WORKS", "#ff0000", "Code must be 3 or 4 letters or digits, such as WRK."],
			["Work", "W-K", "#ff0000", "Code must be 3 or 4 letters or digits, such as WRK."],
			["Work", "WRK", "", "Color is required."],
			["Work", "WRK", "#f4a2b", "Color must be a six-digit hex value such as #4f46e5."],
			["Work", "WRK", "red", "Color must be a six-digit hex value such as #4f46e5."],
		])("rejects (%s, %s, %s) with a message naming the field", async (name, code, color, error) => {
			expect(await service.createBucket(7, name, code, color)).toEqual({ success: false, error });
			expect(bucketRepository.createBucket).not.toHaveBeenCalled();
		});

		// A body is whatever the client posted, so the types are checked at
		// runtime rather than assumed.
		it("rejects fields that are not strings at all", async () => {
			expect(await service.createBucket(7, 42 as unknown as string, null, undefined)).toEqual({
				success: false,
				error: "Name is required.",
			});
			expect(bucketRepository.createBucket).not.toHaveBeenCalled();
		});

		// Differing from the rule only in spelling is corrected, not refused:
		// this is what iOS does to the code field as you type.
		it("trims the name, upper-cases the code and expands shorthand color", async () => {
			vi.mocked(bucketRepository.createBucket).mockResolvedValue(true);

			expect(await service.createBucket(7, "  Work  ", " wrk ", " #ABC ")).toEqual({ success: true, error: null });
			expect(bucketRepository.createBucket).toHaveBeenCalledWith({ name: "Work", code: "WRK", color: "#aabbcc", user_id: 7 });
		});
	});

	describe("updateBucket", () => {
		it("rejects the edit and does not update when the bucket is missing", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(null);

			expect(await service.updateBucket(1, 7, "New", "NEW", "#000000")).toEqual({
				success: false,
				error: "Bucket not found or not authorized.",
			});
			expect(bucketRepository.updateBucket).not.toHaveBeenCalled();
		});

		it("rejects the edit when the bucket belongs to another user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1, 999));

			expect(await service.updateBucket(1, 7, "New", "NEW", "#000000")).toEqual({
				success: false,
				error: "Bucket not found or not authorized.",
			});
			expect(bucketRepository.updateBucket).not.toHaveBeenCalled();
		});

		// Archived on another device while the form was open (#292).
		it("refuses to edit an archived bucket", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), deleted: true });

			const result = await service.updateBucket(1, 7, "New", "NEW", "#000000");
			expect(result.success).toBe(false);
			expect(result.error).toMatch(/deleted/);
			expect(bucketRepository.updateBucket).not.toHaveBeenCalled();
		});

		it("refuses the edit when the bucket is archived between the read and the write", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1));
			vi.mocked(bucketRepository.updateBucket).mockResolvedValue(false);

			const result = await service.updateBucket(1, 7, "New", "NEW", "#000000");
			expect(result.success).toBe(false);
			expect(result.error).toMatch(/deleted/);
		});

		it("updates the bucket when owned by the user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1));
			vi.mocked(bucketRepository.updateBucket).mockResolvedValue(true);

			const result = await service.updateBucket(1, 7, "New", "NEW", "#00ff00");

			expect(result).toEqual({ success: true, error: null });
			expect(bucketRepository.updateBucket).toHaveBeenCalledTimes(1);
			expect(bucketRepository.updateBucket).toHaveBeenCalledWith(1, { name: "New", code: "NEW", color: "#00ff00" });
		});

		// The create and edit endpoints have to reject the same things, or the
		// rule is only as strong as whichever one a client happens to call.
		it.each([
			["", "NEW", "#00ff00", "Name is required."],
			["New", "N", "#00ff00", "Code must be 3 or 4 letters or digits, such as WRK."],
			["New", "NEW", "#f4a2b", "Color must be a six-digit hex value such as #4f46e5."],
		])("rejects (%s, %s, %s) exactly as create does", async (name, code, color, error) => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1));

			expect(await service.updateBucket(1, 7, name, code, color)).toEqual({ success: false, error });
			expect(bucketRepository.updateBucket).not.toHaveBeenCalled();
		});

		// Rows written before the check are not rewritten, so renaming one has to
		// keep working even though its stored code and color would be refused
		// today. Only the unchanged fields get the exemption.
		it("accepts the stored code and color back unchanged", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), code: "B", color: "#f4a2b" });
			vi.mocked(bucketRepository.updateBucket).mockResolvedValue(true);

			expect(await service.updateBucket(1, 7, "New", "B", "#f4a2b")).toEqual({ success: true, error: null });
			expect(bucketRepository.updateBucket).toHaveBeenCalledWith(1, { name: "New", code: "B", color: "#f4a2b" });
		});

		it("still refuses a different invalid color on a legacy row", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), color: "#f4a2b" });

			expect(await service.updateBucket(1, 7, "New", "NEW", "#12345")).toEqual({
				success: false,
				error: "Color must be a six-digit hex value such as #4f46e5.",
			});
			expect(bucketRepository.updateBucket).not.toHaveBeenCalled();
		});
	});

	describe("deleteBucket", () => {
		it("returns false and does not delete when no active bucket is found", async () => {
			vi.mocked(bucketRepository.getActiveBucketById).mockResolvedValue(null);

			expect(await service.deleteBucket(1, 7)).toBe(false);
			expect(bucketRepository.softDeleteBucket).not.toHaveBeenCalled();
		});

		it("soft-deletes the bucket when an active one exists", async () => {
			vi.mocked(bucketRepository.getActiveBucketById).mockResolvedValue(repoBucket(1));
			vi.mocked(bucketRepository.softDeleteBucket).mockResolvedValue(true);

			const result = await service.deleteBucket(1, 7);

			expect(result).toBe(true);
			expect(bucketRepository.softDeleteBucket).toHaveBeenCalledTimes(1);
			expect(bucketRepository.softDeleteBucket).toHaveBeenCalledWith(1, 7);
		});
	});

	describe("restoreBucket", () => {
		it("returns false and does not restore when the bucket is missing", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(null);

			expect(await service.restoreBucket(1, 7)).toBe(false);
			expect(bucketRepository.restoreBucket).not.toHaveBeenCalled();
		});

		it("returns false when the bucket belongs to another user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1, 999), deleted: true });

			expect(await service.restoreBucket(1, 7)).toBe(false);
			expect(bucketRepository.restoreBucket).not.toHaveBeenCalled();
		});

		it("returns false when the bucket is not deleted", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1));

			expect(await service.restoreBucket(1, 7)).toBe(false);
			expect(bucketRepository.restoreBucket).not.toHaveBeenCalled();
		});

		it("restores the bucket when it is a deleted bucket owned by the user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), deleted: true });
			vi.mocked(bucketRepository.restoreBucket).mockResolvedValue(true);

			const result = await service.restoreBucket(1, 7);

			expect(result).toBe(true);
			expect(bucketRepository.restoreBucket).toHaveBeenCalledTimes(1);
			expect(bucketRepository.restoreBucket).toHaveBeenCalledWith(1, 7);
		});
	});

	describe("getDeleteImpact", () => {
		it("returns null when the bucket is missing", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(null);

			expect(await service.getDeleteImpact(1, 7)).toBeNull();
		});

		it("returns null when the bucket belongs to another user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1, 999), deleted: true });

			expect(await service.getDeleteImpact(1, 7)).toBeNull();
		});

		it("returns null when the bucket is not soft-deleted", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1));

			expect(await service.getDeleteImpact(1, 7)).toBeNull();
		});

		it("returns the entry count and running-timer flag for a deleted bucket owned by the user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), deleted: true });
			vi.mocked(entryRepository.countEntriesByBucketId).mockResolvedValue(42);
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);

			expect(await service.getDeleteImpact(1, 7)).toEqual({ EntryCount: 42, HasRunningTimer: false });
			expect(entryRepository.countEntriesByBucketId).toHaveBeenCalledWith(1, 7);
		});

		it("reports HasRunningTimer true only when the active flow uses that bucket", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), deleted: true });
			vi.mocked(entryRepository.countEntriesByBucketId).mockResolvedValue(0);
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue({
				id: 55,
				user_id: 7,
				time_bucket_id: 1,
				description: null,
				start_time: 1000,
			});

			expect(await service.getDeleteImpact(1, 7)).toEqual({ EntryCount: 0, HasRunningTimer: true });

			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue({
				id: 55,
				user_id: 7,
				time_bucket_id: 2,
				description: null,
				start_time: 1000,
			});
			expect(await service.getDeleteImpact(1, 7)).toEqual({ EntryCount: 0, HasRunningTimer: false });
		});
	});

	it("tells devices about an edited bucket, and about no refused edit", async () => {
		vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1));
		vi.mocked(bucketRepository.updateBucket).mockResolvedValueOnce(false).mockResolvedValue(true);

		expect((await service.updateBucket(1, 7, "New", "NEW", "#000000")).success).toBe(false);
		expect(pushService.bucketChanged).not.toHaveBeenCalled();

		expect((await service.updateBucket(1, 7, "New", "NEW", "#000000")).success).toBe(true);
		expect(pushService.bucketChanged).toHaveBeenCalledExactlyOnceWith(7, 1);
	});

	describe("permanentlyDeleteBucket", () => {
		const currentFlow = (bucketId: number): Flow => ({
			id: 55,
			user_id: 7,
			time_bucket_id: bucketId,
			description: null,
			start_time: 1000,
		});

		it("returns false and deletes nothing when the bucket is missing", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(null);

			expect(await service.permanentlyDeleteBucket(1, 7)).toBe(false);
			expect(bucketRepository.deleteBucketById).not.toHaveBeenCalled();
		});

		it("returns false when the bucket belongs to another user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1, 999), deleted: true });

			expect(await service.permanentlyDeleteBucket(1, 7)).toBe(false);
			expect(bucketRepository.deleteBucketById).not.toHaveBeenCalled();
		});

		it("returns false when the bucket is not soft-deleted first", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1));

			expect(await service.permanentlyDeleteBucket(1, 7)).toBe(false);
			expect(bucketRepository.deleteBucketById).not.toHaveBeenCalled();
		});

		it("deletes the bucket and everything referencing it", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), deleted: true });
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);

			const result = await service.permanentlyDeleteBucket(1, 7);

			expect(result).toBe(true);
			expect(tagRepository.deleteEntryTagsByBucketId).toHaveBeenCalledWith(1, 7);
			expect(entryRepository.deleteEntriesByBucketId).toHaveBeenCalledWith(1, 7);
			expect(goalRepository.deleteGoalBucketsByBucketId).toHaveBeenCalledWith(1);
			// Its entries can be anywhere in history: the whole cache is cleared.
			expect(dayRecordRepository.invalidateCache).toHaveBeenCalledWith(7);
			expect(bucketRepository.deleteBucketById).toHaveBeenCalledWith(1, 7);
		});

		it("leaves the current flow alone when it uses a different bucket", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), deleted: true });
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(currentFlow(2));

			expect(await service.permanentlyDeleteBucket(1, 7)).toBe(true);
			expect(flowRepository.getCurrentFlowForUpdate).not.toHaveBeenCalled();
			expect(tagRepository.deleteFlowTagsByFlowId).not.toHaveBeenCalled();
			expect(flowRepository.deleteCurrentFlow).not.toHaveBeenCalled();
			expect(pushService.timerChanged).not.toHaveBeenCalled();
		});

		it("deletes the current flow and its tags when it uses the bucket", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), deleted: true });
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(currentFlow(1));
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(currentFlow(1));

			expect(await service.permanentlyDeleteBucket(1, 7)).toBe(true);
			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(55);
			expect(flowRepository.deleteCurrentFlow).toHaveBeenCalledWith(7);
			expect(pushService.timerChanged).toHaveBeenCalledExactlyOnceWith(7);
		});

		it("locks a running flow on the bucket before deleting any tag rows", async () => {
			const order: string[] = [];
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue({ ...repoBucket(1), deleted: true });
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(currentFlow(1));
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockImplementation(async () => { order.push("lockFlow"); return currentFlow(1); });
			vi.mocked(tagRepository.deleteEntryTagsByBucketId).mockImplementation(async () => { order.push("entryTags"); return true; });
			vi.mocked(tagRepository.deleteFlowTagsByFlowId).mockImplementation(async () => { order.push("flowTags"); return true; });
			vi.mocked(flowRepository.deleteCurrentFlow).mockImplementation(async () => { order.push("flow"); return true; });

			expect(await service.permanentlyDeleteBucket(1, 7)).toBe(true);
			expect(order).toEqual(["lockFlow", "entryTags", "flowTags", "flow"]);
		});
	});
});
