import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { FlowService } from "~~/app/utils/server/services/FlowService";
import { mockFlowRepository, mockBucketRepository, mockEntryRepository, mockTagRepository, mockTransactionManager, mockDayRecordRepository, mockTimezoneService, mockPushService } from "../helpers/mocks";
import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import { FlowAlreadyRunningError, type IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { IBucketRepository } from "~~/app/utils/server/repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { IPushService } from "~~/app/utils/server/services/interfaces/IPushService";
import type { ITagRepository } from "~~/app/utils/server/repositories/interfaces/ITagRepository";
import type { Flow } from "~~/shared/types/repository/Flow";
import type { Bucket } from "~~/shared/types/repository/Bucket";
import type { Tag as RepositoryTag } from "~~/shared/types/repository/Tag";
import { MAX_ENTRY_DURATION_SECONDS } from "~~/shared/utils/entryBounds";

describe("FlowService", () => {
	let flowRepository: IFlowRepository;
	let bucketRepository: IBucketRepository;
	let entryRepository: IEntryRepository;
	let tagRepository: ITagRepository;
	let pushService: IPushService;
	let service: FlowService;

	const NOW_MS = Date.parse("2026-06-13T17:00:00.000Z");
	const NOW_S = Math.floor(NOW_MS / 1000);
	let dayRecordRepository: IDayRecordRepository;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(NOW_MS));
		flowRepository = mockFlowRepository();
		bucketRepository = mockBucketRepository();
		entryRepository = mockEntryRepository();
		tagRepository = mockTagRepository();
		pushService = mockPushService();
		dayRecordRepository = mockDayRecordRepository();
		const dayCacheService = new DayCacheService({ transactionManager: mockTransactionManager(), dayRecordRepository, timezoneService: mockTimezoneService() });
		service = new FlowService({ dayCacheService, flowRepository, bucketRepository, entryRepository, tagRepository, pushService, transactionManager: mockTransactionManager() });
		vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([]);
		// Ownership checks pass by default; individual tests override to exercise rejections.
		vi.mocked(bucketRepository.getBucketById).mockImplementation(async (bucketId: number) => bucket({ id: bucketId }));
		vi.mocked(bucketRepository.getActiveBucketById).mockImplementation(async (bucketId: number) => bucket({ id: bucketId }));
		vi.mocked(tagRepository.getTagsByIds).mockImplementation(async (tagIds: number[]) =>
			tagIds.map((id) => ({ id, name: "t", code: "T", color: "#000", user_id: 7 })));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	const flow = (overrides: Partial<Flow> = {}): Flow => ({
		id: 1,
		user_id: 7,
		time_bucket_id: 5,
		description: "old",
		start_time: 1000,
		...overrides,
	});

	const bucket = (overrides: Partial<Bucket> = {}): Bucket => ({
		id: 10,
		name: "Work",
		code: "W",
		color: "#f00",
		user_id: 7,
		deleted: false,
		...overrides,
	});

	describe("getCurrentFlow", () => {
		it("returns a not-running view when there is no current flow", async () => {
			vi.mocked(flowRepository.getCurrentFlowWithBucket).mockResolvedValue(null);

			const result = await service.getCurrentFlow(7);

			expect(result.IsRunning).toBe(false);
			expect(result.Id).toBeNull();
			expect(result.Tags).toEqual([]);
			expect(tagRepository.getFlowTagsByFlowId).not.toHaveBeenCalled();
		});

		it("builds a running view with duration, tags, and text version", async () => {
			vi.mocked(flowRepository.getCurrentFlowWithBucket).mockResolvedValue({
				flow: flow({ id: 1, start_time: NOW_S - 120, description: "deep work" }),
				bucket: bucket(),
			});
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([
				{ id: 1, flow_id: 1, tag_id: 3 },
			]);

			const result = await service.getCurrentFlow(7);

			expect(result).toMatchObject({
				Id: 1,
				StartTime: NOW_S - 120,
				Duration: 120,
				Description: "deep work",
				TimeBucketId: 10,
				TimeBucketName: "Work",
				Code: "W",
				TextVersion: "Work: 02:00",
				IsRunning: true,
				Tags: [3],
			});
		});
	});

	describe("newFlow", () => {
		it("returns false when neither a bucket id nor a code is provided", async () => {
			expect(await service.newFlow(7, {})).toBe(false);
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("returns false when the provided code does not resolve to a bucket", async () => {
			vi.mocked(bucketRepository.getActiveBucketByCode).mockResolvedValue(null);

			expect(await service.newFlow(7, { code: "ZZ" })).toBe(false);
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("returns false when the bucket id does not belong to the user", async () => {
			vi.mocked(bucketRepository.getActiveBucketById).mockResolvedValue(null);

			expect(await service.newFlow(7, { timeBucketId: 10 })).toBe(false);
			expect(bucketRepository.getActiveBucketById).toHaveBeenCalledWith(10, 7);
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("returns false when some requested tags do not belong to the user", async () => {
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]); // requested [9] but none resolved

			expect(await service.newFlow(7, { timeBucketId: 10, newTags: [9] })).toBe(false);
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("refuses more than 100 tags without calling getTagsByIds", async () => {
			const tooManyTags = Array.from({ length: 101 }, (_, i) => i + 1);

			expect(await service.newFlow(7, { timeBucketId: 10, newTags: tooManyTags })).toBe(false);
			expect(tagRepository.getTagsByIds).not.toHaveBeenCalled();
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("creates a brand new flow (with tags) when none is running", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);
			vi.mocked(flowRepository.createFlow).mockResolvedValue(77);

			const result = await service.newFlow(7, { timeBucketId: 10, description: "d", startTime: NOW_S - 2000, newTags: [9] });

			expect(result).toBe(true);
			expect(flowRepository.createFlow).toHaveBeenCalledWith({
				user_id: 7,
				time_bucket_id: 10,
				description: "d",
				start_time: NOW_S - 2000,
			});
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(77, [9]);
		});

		it("refuses a start further back than an entry may last, or before 2000", async () => {
			expect(await service.newFlow(7, { timeBucketId: 10, startTime: NOW_S - MAX_ENTRY_DURATION_SECONDS - 1 })).toBe(false);
			expect(await service.newFlow(7, { timeBucketId: 10, startTime: 0 })).toBe(false);
			expect(await service.newFlow(7, { timeBucketId: 10, startTime: NOW_S - MAX_ENTRY_DURATION_SECONDS })).toBe(true);
		});

		it("keeps a switch contiguous when banking crosses a second boundary", async () => {
			const startTime = NOW_S - 3600;
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ start_time: startTime }));
			vi.mocked(entryRepository.createEntry).mockResolvedValue(50);
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockImplementationOnce(async () => {
				// The request is waiting on the old timer's tags as the next second arrives.
				vi.setSystemTime(NOW_MS + 1000);
				return [];
			});

			expect(await service.newFlow(7, { timeBucketId: 10, expectedStartTime: startTime })).toBe(true);
			const storedEntry = vi.mocked(entryRepository.createEntry).mock.calls[0]?.[0];
			const successor = vi.mocked(flowRepository.restartFlow).mock.calls[0]?.[1];
			expect(storedEntry?.end_time).toBeDefined();
			expect(successor?.start_time).toBe(storedEntry?.end_time);
		});

		it("closes the running flow into an entry before starting the new one", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, time_bucket_id: 5, description: "old", start_time: 1000 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 3 }]);
			vi.mocked(entryRepository.createEntry).mockResolvedValue(50);

			const result = await service.newFlow(7, { timeBucketId: 10, description: "new", newTags: [9] });

			expect(result).toBe(true);
			// Old flow becomes a closed entry ending now, carrying its tags.
			expect(entryRepository.createEntry).toHaveBeenCalledWith({
				user_id: 7,
				time_bucket_id: 5,
				description: "old",
				start_time: 1000,
				end_time: NOW_S,
			});
			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(1);
			expect(tagRepository.createEntryTags).toHaveBeenCalledWith(50, [3]);
			// The next segment gets its own ID and tag links.
			expect(flowRepository.restartFlow).toHaveBeenCalledWith(1, {
				description: "new",
				start_time: NOW_S,
				time_bucket_id: 10,
			});
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(2, [9]);
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("COR-11: a backdated switch stops the old timer at the new timer's start", async () => {
			const startTime = NOW_S - 1800;
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ start_time: NOW_S - 3600 }));

			expect(await service.newFlow(7, { timeBucketId: 10, startTime })).toBe(true);
			expect(entryRepository.createEntry).toHaveBeenCalledWith(expect.objectContaining({ end_time: startTime }));
			expect(flowRepository.restartFlow).toHaveBeenCalledWith(1, expect.objectContaining({ start_time: startTime }));
		});

		it("refuses a switch before the running timer began", async () => {
			const startTime = NOW_S - 1800;
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ start_time: startTime }));

			expect(await service.newFlow(7, { timeBucketId: 10, startTime: startTime - 1 })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.restartFlow).not.toHaveBeenCalled();
		});

		it("reports failure rather than a false success when another start won the race", async () => {
			// With no flow row there is nothing to lock, so the unique
			// constraint on `time_flows.user_id` is what refuses the second
			// insert. The caller should hear that it did not start a flow.
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);
			vi.mocked(flowRepository.createFlow).mockRejectedValue(new FlowAlreadyRunningError());

			expect(await service.newFlow(7, { timeBucketId: 10, newTags: [9] })).toBe(false);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("lets a failure that is not the conflict surface", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);
			vi.mocked(flowRepository.createFlow).mockRejectedValue(new Error("connection lost"));

			await expect(service.newFlow(7, { timeBucketId: 10 })).rejects.toThrow("connection lost");
		});

		// Quick entry previews “Start tracking” from the timer it read when it
		// opened; a timer started meanwhile on another device must not be
		// banked and replaced behind that preview.
		describe("with an expected timer", () => {
			it("refuses to replace a timer the caller expected not to be running", async () => {
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ start_time: 1000 }));

				expect(await service.newFlow(7, { timeBucketId: 10, expectedStartTime: null })).toBe(false);
				expect(entryRepository.createEntry).not.toHaveBeenCalled();
				expect(flowRepository.restartFlow).not.toHaveBeenCalled();
				expect(flowRepository.createFlow).not.toHaveBeenCalled();
			});

			it("refuses when the running timer is not the one the caller expected", async () => {
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ start_time: 1000 }));

				expect(await service.newFlow(7, { timeBucketId: 10, expectedStartTime: 900 })).toBe(false);
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);
				expect(await service.newFlow(7, { timeBucketId: 10, expectedStartTime: 1000 })).toBe(false);
				expect(entryRepository.createEntry).not.toHaveBeenCalled();
				expect(flowRepository.createFlow).not.toHaveBeenCalled();
			});

			it("starts or replaces when the timer is as expected", async () => {
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);
				vi.mocked(flowRepository.createFlow).mockResolvedValue(2);
				expect(await service.newFlow(7, { timeBucketId: 10, expectedStartTime: null })).toBe(true);
				expect(flowRepository.createFlow).toHaveBeenCalled();

				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ start_time: 1000 }));
				vi.mocked(entryRepository.createEntry).mockResolvedValue(50);
				expect(await service.newFlow(7, { timeBucketId: 10, expectedStartTime: 1000 })).toBe(true);
				expect(flowRepository.restartFlow).toHaveBeenCalled();
			});

			it.each(["1000", 1000.5, {}, true])("refuses a malformed expectation %j before any repository call", async (expected) => {
				expect(await service.newFlow(7, { timeBucketId: 10, expectedStartTime: expected as number })).toBe(false);
				expect(bucketRepository.getActiveBucketById).not.toHaveBeenCalled();
				expect(flowRepository.getCurrentFlowForUpdate).not.toHaveBeenCalled();
			});
		});
	});

	describe("replaceFlow", () => {
		it("returns false when neither a bucket id nor a code is provided", async () => {
			expect(await service.replaceFlow(7, {})).toBe(false);
		});

		it("returns false when the bucket id does not belong to the user", async () => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect(await service.replaceFlow(7, { timeBucketId: 10 })).toBe(false);
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});

		it("returns false when some requested tags do not belong to the user", async () => {
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]); // requested [9] but none resolved

			expect(await service.replaceFlow(7, { timeBucketId: 10, newTags: [9] })).toBe(false);
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});

		it.each([null, 0, 1.5, "1", 2147483648])("rejects malformed expected flow ID %j", async (expectedFlowId) => {
			expect(await service.replaceFlow(7, { timeBucketId: 10, expectedFlowId: expectedFlowId as number })).toBe(false);
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
			expect(flowRepository.getCurrentFlowForUpdate).not.toHaveBeenCalled();
		});

		it("COR-8: replacing a timer reports failure and skips tag work when there is no timer to update", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(null);

			const result = await service.replaceFlow(7, { timeBucketId: 10, newTags: [9] });

			expect(result).toBe(false);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("replaces the tag set when new tags are given", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 5, tag_id: 3 }]);

			await service.replaceFlow(7, { timeBucketId: 10, newTags: [9] });

			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(5);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(5, [9]);
		});

		it("swaps one tag for another even when the count is unchanged", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 5, tag_id: 3 }]);

			await service.replaceFlow(7, { timeBucketId: 10, newTags: [9] });

			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(5);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(5, [9]);
		});

		// Hackathon security review S4: a flow backdated to 1970 banked a
		// 56-year entry on stop, and every later edit or split of it refreshed
		// each of its days.
		it("refuses a start further back than an entry may last", async () => {
			expect(await service.replaceFlow(7, { timeBucketId: 10, startTime: NOW_S - MAX_ENTRY_DURATION_SECONDS - 1 })).toBe(false);
			expect(await service.replaceFlow(7, { timeBucketId: 10, startTime: 0 })).toBe(false);
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});

		// The adjust form resends the start it loaded. A timer left running past
		// the cap must still take a description, bucket or tag change.
		it("keeps an unchanged start on a timer running longer than an entry may last", async () => {
			const longAgo = NOW_S - MAX_ENTRY_DURATION_SECONDS - 3600;
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 5, start_time: longAgo }));
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);

			expect(await service.replaceFlow(7, { timeBucketId: 10, description: "renamed", startTime: longAgo })).toBe(true);
			expect(flowRepository.updateCurrentFlow).toHaveBeenCalledWith(7, { description: "renamed", time_bucket_id: 10 }, undefined);
		});

		it("still refuses moving such a timer's start", async () => {
			const longAgo = NOW_S - MAX_ENTRY_DURATION_SECONDS - 3600;
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 5, start_time: longAgo }));

			expect(await service.replaceFlow(7, { timeBucketId: 10, startTime: longAgo - 60 })).toBe(false);
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});

		it("clears the tags when an empty list is given, with or without a start time", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);
			// A non-empty existing set, so the empty list has something to clear.
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 5, tag_id: 3 }]);

			await service.replaceFlow(7, { timeBucketId: 10, newTags: [] });
			await service.replaceFlow(7, { timeBucketId: 10, startTime: NOW_S - 3000, newTags: [] });

			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledTimes(2);
			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(5);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("leaves the tags alone when new tags are omitted", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);

			await service.replaceFlow(7, { timeBucketId: 10, startTime: NOW_S - 3000 });

			expect(tagRepository.getFlowTagsByFlowId).not.toHaveBeenCalled();
			expect(tagRepository.deleteFlowTagsByFlowId).not.toHaveBeenCalled();
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("writes nothing when the same tag set is resubmitted, in any order", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([
				{ id: 1, flow_id: 5, tag_id: 3 },
				{ id: 2, flow_id: 5, tag_id: 9 },
			]);

			await service.replaceFlow(7, { timeBucketId: 10, newTags: [9, 3] });

			expect(tagRepository.deleteFlowTagsByFlowId).not.toHaveBeenCalled();
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("rewrites the rows to repair a flow that already holds duplicate tag rows", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);
			// The same distinct id, but stored twice — a set-equal but not row-equal state.
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([
				{ id: 1, flow_id: 5, tag_id: 9 },
				{ id: 2, flow_id: 5, tag_id: 9 },
			]);

			await service.replaceFlow(7, { timeBucketId: 10, newTags: [9] });

			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(5);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(5, [9]);
		});

		it("deduplicates a repeated tag id before writing", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 5, tag_id: 3 }]);

			await service.replaceFlow(7, { timeBucketId: 10, newTags: [9, 9] });

			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(5, [9]);
		});

		it("rejects a repeated tag id the user does not own", async () => {
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]); // owns none

			expect(await service.replaceFlow(7, { timeBucketId: 10, newTags: [9, 9] })).toBe(false);
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});

		it("allows resubmitting an unchanged stored tag set above 100 without querying getTagsByIds or rewriting tags", async () => {
			const legacyTags = Array.from({ length: 105 }, (_, i) => i + 1);
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 5 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue(
				legacyTags.map((tag_id, index) => ({ id: index + 1, flow_id: 5, tag_id })),
			);
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);

			expect(await service.replaceFlow(7, {
				timeBucketId: 10,
				description: "still going",
				newTags: [...legacyTags].reverse(),
			})).toBe(true);
			expect(tagRepository.getTagsByIds).not.toHaveBeenCalled();
			expect(tagRepository.deleteFlowTagsByFlowId).not.toHaveBeenCalled();
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
			expect(flowRepository.updateCurrentFlow).toHaveBeenCalled();
		});

		it("refuses a changed tag set above 100 without querying getTagsByIds or updating the flow", async () => {
			const legacyTags = Array.from({ length: 105 }, (_, i) => i + 1);
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 5 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue(
				legacyTags.map((tag_id, index) => ({ id: index + 1, flow_id: 5, tag_id })),
			);

			expect(await service.replaceFlow(7, {
				timeBucketId: 10,
				newTags: [...legacyTags, 999],
			})).toBe(false);
			expect(tagRepository.getTagsByIds).not.toHaveBeenCalled();
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});
	});

	describe("splitFlow", () => {
        it.each([5, {}, "12", ["1"], [1.5], [null], [Number.MAX_SAFE_INTEGER + 1], [2147483648], [0], [-1]])(
            "refuses malformed tag IDs %j before any repository call",
            async (newTags) => {
                expect(await service.splitFlow(7, { newTags: newTags as number[] })).toBe(false);
                expect(tagRepository.getTagsByIds).not.toHaveBeenCalled();
                expect(flowRepository.getCurrentFlowForUpdate).not.toHaveBeenCalled();
                expect(entryRepository.createEntry).not.toHaveBeenCalled();
            },
        );

		it("refuses more than 100 tags without calling getTagsByIds", async () => {
			const tooManyTags = Array.from({ length: 101 }, (_, i) => i + 1);

			expect(await service.splitFlow(7, { splitTimeAgo: 60, newTags: tooManyTags })).toBe(false);
			expect(tagRepository.getTagsByIds).not.toHaveBeenCalled();
			expect(flowRepository.getCurrentFlowForUpdate).not.toHaveBeenCalled();
		});
		it("returns false and does nothing when there is no current flow", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);

			expect(await service.splitFlow(7, { splitTimestamp: 2000 })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.restartFlow).not.toHaveBeenCalled();
		});

		it.each([[[4, 4]], [[]]])(
			"replaces continuing tags with %j after banking the old tags",
			async (ids) => {
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(
					flow({ id: 1, start_time: 1000 }),
				);
				vi.mocked(tagRepository.getTagsByIds).mockResolvedValue(
					ids.length ? [tagRow({ id: 4 })] : [],
				);
				vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([
					{ id: 1, flow_id: 1, tag_id: 3 },
				]);
				vi.mocked(entryRepository.createEntry).mockResolvedValue(60);
				expect(
					await service.splitFlow(7, { splitTimestamp: 2000, newTags: ids }),
				).toBe(true);
				expect(tagRepository.createEntryTags).toHaveBeenCalledWith(60, [3]);
				expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(1);
				if (ids.length)
					expect(tagRepository.createFlowTags).toHaveBeenCalledWith(2, [4]);
				else expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
			},
		);

		it("refuses foreign replacement tags before banking anything", async () => {
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);
			expect(
				await service.splitFlow(7, { splitTimestamp: 2000, newTags: [99] }),
			).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("closes the elapsed portion into an entry and restarts the flow at the split point", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, time_bucket_id: 5, description: "old", start_time: 1000 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 3 }]);
			vi.mocked(entryRepository.createEntry).mockResolvedValue(60);

			const result = await service.splitFlow(7, { splitTimestamp: 2000, timeBucketId: 10, description: "next" });

			expect(result).toBe(true);
			expect(entryRepository.createEntry).toHaveBeenCalledWith({
				user_id: 7,
				time_bucket_id: 5,
				description: "old",
				start_time: 1000,
				end_time: 2000,
			});
			expect(tagRepository.createEntryTags).toHaveBeenCalledWith(60, [3]);
			expect(flowRepository.restartFlow).toHaveBeenCalledWith(1, {
				description: "next",
				start_time: 2000,
				time_bucket_id: 10,
			});
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(2, [3]);
		});

		it("returns false when the bucket id does not belong to the user", async () => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect(await service.splitFlow(7, { splitTimestamp: 2000, timeBucketId: 10 })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.restartFlow).not.toHaveBeenCalled();
		});

		// #161: a split point outside the running flow banks a stretch that runs
		// backwards or occupies no time at all.
		it("refuses a split point at or before the flow start", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: 1000 }));

			expect(await service.splitFlow(7, { splitTimestamp: 1000 })).toBe(false);
			expect(await service.splitFlow(7, { splitTimestamp: 900 })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.restartFlow).not.toHaveBeenCalled();
		});

		it("refuses a split point in the future", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: 1000 }));

			expect(await service.splitFlow(7, { splitTimestamp: NOW_S + 60 })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.restartFlow).not.toHaveBeenCalled();
		});

		it("refuses when the running timer is not the one the caller expected", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: 1000 }));

			expect(await service.splitFlow(7, { splitTimestamp: 2000, expectedStartTime: 1500 })).toBe(false);
			expect(await service.splitFlow(7, { splitTimestamp: 2000, expectedStartTime: null })).toBe(false);
			expect(await service.splitFlow(7, { splitTimestamp: 2000, expectedStartTime: "1000" as unknown as number })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.restartFlow).not.toHaveBeenCalled();
		});

		it("splits when the running timer is the one the caller expected", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: 1000 }));
			vi.mocked(entryRepository.createEntry).mockResolvedValue(60);

			expect(await service.splitFlow(7, { splitTimestamp: 2000, expectedStartTime: 1000 })).toBe(true);
			expect(flowRepository.restartFlow).toHaveBeenCalledWith(1, expect.objectContaining({ start_time: 2000 }));
		});

		it("derives the split point from splitTimeAgo when no timestamp is given", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, time_bucket_id: 5 }));
			vi.mocked(entryRepository.createEntry).mockResolvedValue(60);

			await service.splitFlow(7, { splitTimeAgo: 300 });

			expect(entryRepository.createEntry).toHaveBeenCalledWith(
				expect.objectContaining({ end_time: NOW_S - 300 }),
			);
			// No new bucket resolved → keep the existing one.
			expect(flowRepository.restartFlow).toHaveBeenCalledWith(1, expect.objectContaining({ time_bucket_id: 5, start_time: NOW_S - 300 }));
		});

		it("rejects fractional timestamps, NaN/non-integer splitTimeAgo, and providing both splitTimestamp and splitTimeAgo (#282)", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: 1000 }));
			for (const bad of [
				{ splitTimestamp: 2000.5 },
				{ splitTimestamp: "abc" as unknown as number },
				{ splitTimeAgo: "abc" as unknown as number },
				{ splitTimeAgo: 30.5 },
				{ splitTimeAgo: -5 },
				{ splitTimestamp: 2000, splitTimeAgo: 300 },
				{ splitTimestamp: 2000, description: "a".repeat(256) },
				{ splitTimestamp: 2000, description: "hi\u0000x" },
			]) {
				expect(await service.splitFlow(7, bad)).toBe(false);
			}
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.restartFlow).not.toHaveBeenCalled();
		});
	});

	describe("future transition timestamps", () => {
		// #161: a flow that has not started yet cannot be running, and its start
		// would sit ahead of the moment the next transition banks it at.
		it("refuses to start a flow in the future", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);

			expect(await service.newFlow(7, { timeBucketId: 5, startTime: NOW_S + 60 })).toBe(false);
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
			expect(flowRepository.restartFlow).not.toHaveBeenCalled();
		});

		it("refuses to move a flow's start into the future", async () => {
			expect(await service.replaceFlow(7, { timeBucketId: 5, startTime: NOW_S + 60 })).toBe(false);
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});

		it("still accepts a start time of exactly now", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);

			expect(await service.newFlow(7, { timeBucketId: 5, startTime: NOW_S })).toBe(true);
			expect(flowRepository.createFlow).toHaveBeenCalledWith(expect.objectContaining({ start_time: NOW_S }));
		});

		// A flow whose start is already in the future can only come from data
		// written before those guards existed. Stopping it must still clear the
		// flow, but must not mint the backwards entry that would represent it.
		it("stops a flow starting in the future without banking a backwards entry", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: NOW_S + 600 }));

			expect(await service.stopFlow(7)).toBe(true);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.deleteCurrentFlow).toHaveBeenCalledWith(7);
		});
	});

	describe("stopFlow", () => {
		it("refuses to stop a timer other than the one the caller expected", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: 1000 }));

			expect(await service.stopFlow(7, { expectedStartTime: 900 })).toBe(false);
			expect(await service.stopFlow(7, { expectedStartTime: "1000" as unknown as number })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.deleteCurrentFlow).not.toHaveBeenCalled();

			vi.mocked(entryRepository.createEntry).mockResolvedValue(70);
			expect(await service.stopFlow(7, { expectedStartTime: 1000 })).toBe(true);
			expect(flowRepository.deleteCurrentFlow).toHaveBeenCalledWith(7);
		});

		it("returns false when there is no current flow", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);

			expect(await service.stopFlow(7)).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("writes the final entry, clears tags, and deletes the flow", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, time_bucket_id: 5, description: "done", start_time: 1000 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 3 }]);
			vi.mocked(entryRepository.createEntry).mockResolvedValue(70);

			const result = await service.stopFlow(7);

			expect(result).toBe(true);
			expect(entryRepository.createEntry).toHaveBeenCalledWith({
				user_id: 7,
				time_bucket_id: 5,
				description: "done",
				start_time: 1000,
				end_time: NOW_S,
			});
			expect(tagRepository.createEntryTags).toHaveBeenCalledWith(70, [3]);
			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(1);
			expect(flowRepository.deleteCurrentFlow).toHaveBeenCalledWith(7);
		});

		describe("at a chosen end time", () => {
			it("banks the timer up to that time, with its tags", async () => {
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, time_bucket_id: 5, description: "late", start_time: 1000 }));
				vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 3 }]);
				vi.mocked(entryRepository.createEntry).mockResolvedValue(70);

				expect(await service.stopFlow(7, { expectedStartTime: 1000, endTime: 5000 })).toBe(true);
				expect(entryRepository.createEntry).toHaveBeenCalledWith(expect.objectContaining({ start_time: 1000, end_time: 5000 }));
				expect(tagRepository.createEntryTags).toHaveBeenCalledWith(70, [3]);
				expect(flowRepository.deleteCurrentFlow).toHaveBeenCalledWith(7);
			});

			it("clears the cached days from the timer's start to now", async () => {
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: NOW_S - 36_000 }));
				vi.mocked(entryRepository.createEntry).mockResolvedValue(70);

				expect(await service.stopFlow(7, { endTime: NOW_S - 30_000 })).toBe(true);
				expect(dayRecordRepository.invalidateCache).toHaveBeenCalled();
			});

			it.each([
				["on the start", 1000],
				["before the start", 999],
			])("refuses an end %s, writing nothing", async (_label, endTime) => {
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: 1000 }));

				expect(await service.stopFlow(7, { endTime })).toBe(false);
				expect(entryRepository.createEntry).not.toHaveBeenCalled();
				expect(flowRepository.deleteCurrentFlow).not.toHaveBeenCalled();
			});

			it.each([
				["in the future", NOW_S + 1],
				["not a whole number", 1500.5],
				["a string", "1500"],
				["far past what a date holds", 1e20],
			])("refuses an end %s before taking any lock", async (_label, endTime) => {
				expect(await service.stopFlow(7, { endTime: endTime as number })).toBe(false);
				expect(dayRecordRepository.lockUserCache).not.toHaveBeenCalled();
				expect(flowRepository.getCurrentFlowForUpdate).not.toHaveBeenCalled();
			});

			it("refuses when the timer isn't the one the caller expected", async () => {
				vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: 2000 }));

				expect(await service.stopFlow(7, { expectedStartTime: 1000, endTime: 5000 })).toBe(false);
				expect(entryRepository.createEntry).not.toHaveBeenCalled();
			});
		});
	});

	describe("serializing transitions", () => {
		/**
		 * Each of these decides what to write from what it reads, so the read
		 * has to be the locking one and it has to happen inside the
		 * transaction. Reading through `getCurrentFlow` instead would put the
		 * decision back outside any lock, which is what let two simultaneous
		 * requests bank the same stretch of time twice.
		 */

		it.each([
			["newFlow", async () => { await service.newFlow(7, { timeBucketId: 10 }); }],
			["splitFlow", async () => { await service.splitFlow(7, { splitTimestamp: 2000 }); }],
			["stopFlow", async () => { await service.stopFlow(7); }],
		])("%s reads the flow under the lock", async (_name, transition) => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(entryRepository.createEntry).mockResolvedValue(80);

			await transition();

			expect(flowRepository.getCurrentFlowForUpdate).toHaveBeenCalledWith(7);
			expect(flowRepository.getCurrentFlow).not.toHaveBeenCalled();
		});
	});

	const tagRow = (overrides: Partial<RepositoryTag> = {}): RepositoryTag => ({
		id: 9,
		name: "Reading",
		code: "REA",
		color: "#0f0",
		user_id: 7,
		...overrides,
	});

	describe("addTagToCurrentFlow", () => {
		it("returns false when neither a tag id nor a code is provided", async () => {
			expect(await service.addTagToCurrentFlow(7, {})).toBe(false);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("returns false when the tag id does not resolve to a tag", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow());
			vi.mocked(tagRepository.getTagById).mockResolvedValue(null);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(false);
			expect(tagRepository.getTagById).toHaveBeenCalledWith(9, 7);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("returns false when the code does not resolve to a tag", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow());
			vi.mocked(tagRepository.getTagByCode).mockResolvedValue(null);

			expect(await service.addTagToCurrentFlow(7, { code: "ZZZ" })).toBe(false);
			expect(tagRepository.getTagByCode).toHaveBeenCalledWith(7, "ZZZ");
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("returns false when there is no running flow", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue(tagRow());
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(false);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("adds the tag (resolved by id) to the running flow", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue(tagRow());
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([]);
			vi.mocked(tagRepository.createFlowTags).mockResolvedValue(true);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(true);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(1, [9]);
		});

		it("locks the running flow, in a transaction, before checking and writing its tags", async () => {
			const transactionManager = mockTransactionManager();
			let inTransaction = false;
			vi.mocked(transactionManager.run).mockImplementation(async (work) => {
				inTransaction = true;
				try { return await work(); } finally { inTransaction = false; }
			});
			const lockingService = new FlowService({ dayCacheService: new DayCacheService({ transactionManager: mockTransactionManager(), dayRecordRepository, timezoneService: mockTimezoneService() }), flowRepository, bucketRepository, entryRepository, tagRepository, pushService, transactionManager });
			const seen: string[] = [];
			vi.mocked(tagRepository.getTagById).mockResolvedValue(tagRow());
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockImplementation(async () => { seen.push(`lock:${inTransaction}`); return flow({ id: 1 }); });
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockImplementation(async () => { seen.push(`check:${inTransaction}`); return []; });
			vi.mocked(tagRepository.createFlowTags).mockImplementation(async () => { seen.push(`write:${inTransaction}`); return true; });

			expect(await lockingService.addTagToCurrentFlow(7, { tagId: 9 })).toBe(true);
			expect(seen).toEqual(["lock:true", "check:true", "write:true"]);
			expect(flowRepository.getCurrentFlow).not.toHaveBeenCalled();
			expect(dayRecordRepository.lockUserCache).not.toHaveBeenCalled();
		});

		it("adds the tag (resolved by code) to the running flow", async () => {
			vi.mocked(tagRepository.getTagByCode).mockResolvedValue(tagRow({ id: 12, code: "REA" }));
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([]);
			vi.mocked(tagRepository.createFlowTags).mockResolvedValue(true);

			expect(await service.addTagToCurrentFlow(7, { code: "REA" })).toBe(true);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(1, [12]);
		});

		it("is idempotent when the tag is already on the flow", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue(tagRow());
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 9 }]);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(true);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});
	});

	describe("clearCurrentFlowTags", () => {
		it("returns false when there is no running flow", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);

			expect(await service.clearCurrentFlowTags(7)).toBe(false);
			expect(tagRepository.deleteFlowTagsByFlowId).not.toHaveBeenCalled();
		});

		it("clears all tags from the running flow", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(tagRepository.deleteFlowTagsByFlowId).mockResolvedValue(true);

			expect(await service.clearCurrentFlowTags(7)).toBe(true);
			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(1);
			expect(flowRepository.getCurrentFlow).not.toHaveBeenCalled();
		});
	});

	// The days a timer write clears are worked out before the checks that
	// refuse it, so a refused time must name none: one decades away would
	// clear the whole history, and one past what a date can hold would fail
	// the request instead of refusing it.
	describe("cache scope of a refused time", () => {
		it.each([
			["far future", 1e15],
			["beyond a PostgreSQL date", 1e12],
			["the epoch", 0],
		])("refuses a start at %s and clears only today's days", async (_label, startTime) => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);

			expect(await service.newFlow(7, { timeBucketId: 5, startTime })).toBe(false);
			expect(await service.splitFlow(7, { splitTimestamp: startTime })).toBe(false);

			expect(dayRecordRepository.deleteDayRecordsBetween).not.toHaveBeenCalled();
			for (const [, dates] of vi.mocked(dayRecordRepository.invalidateCache).mock.calls) {
				expect(dates).toEqual(["2026-06-13"]);
			}
		});
	});

	describe("telling other devices", () => {
		const origin = { apiKeyId: 12 };

		beforeEach(() => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(flow({ id: 1, start_time: NOW_S - 600 }));
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(1);
			vi.mocked(entryRepository.createEntry).mockResolvedValue(70);
		});

		it("reports a started timer as started, with the key that started it", async () => {
			expect(await service.newFlow(7, { timeBucketId: 5 }, origin)).toBe(true);
			expect(pushService.timerChanged).toHaveBeenCalledExactlyOnceWith(7, { apiKeyId: 12, started: true });
		});

		it.each([
			["an adjustment", async () => await service.replaceFlow(7, { timeBucketId: 5 }, origin)],
			["a split", async () => await service.splitFlow(7, { splitTimeAgo: 60 }, origin)],
			["a stop", async () => await service.stopFlow(7, {}, origin)],
		])("reports %s as a change to the running timer", async (_name, change) => {
			expect(await change()).toBe(true);
			expect(pushService.timerChanged).toHaveBeenCalledExactlyOnceWith(7, origin);
		});

		it("reports only once the change has committed", async () => {
			let committed = false;
			const transactionManager = mockTransactionManager();
			vi.mocked(transactionManager.run).mockImplementation(async (work) => {
				const result = await work();
				await Promise.resolve();
				committed = true;
				return result;
			});
			const dayCacheService = new DayCacheService({ transactionManager, dayRecordRepository, timezoneService: mockTimezoneService() });
			const committing = new FlowService({ dayCacheService, flowRepository, bucketRepository, entryRepository, tagRepository, pushService, transactionManager: mockTransactionManager() });
			vi.mocked(pushService.timerChanged).mockImplementation(() => { expect(committed).toBe(true); });

			await committing.stopFlow(7);
			expect(pushService.timerChanged).toHaveBeenCalledTimes(1);
		});

		it("reports nothing for a refused change", async () => {
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockResolvedValue(null);
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(null);

			expect(await service.newFlow(7, { timeBucketId: 5, expectedStartTime: 1 })).toBe(false);
			expect(await service.replaceFlow(7, { timeBucketId: 5 })).toBe(false);
			expect(await service.splitFlow(7, {})).toBe(false);
			expect(await service.stopFlow(7)).toBe(false);
			expect(pushService.timerChanged).not.toHaveBeenCalled();
		});

		it("reports no tag change, which no device draws", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue({ id: 9, name: "t", code: "T", color: "#000", user_id: 7 });
			vi.mocked(tagRepository.createFlowTags).mockResolvedValue(true);
			vi.mocked(tagRepository.deleteFlowTagsByFlowId).mockResolvedValue(true);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(true);
			expect(await service.clearCurrentFlowTags(7)).toBe(true);
			expect(pushService.timerChanged).not.toHaveBeenCalled();
		});
	});
});
