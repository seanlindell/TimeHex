import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { FlowService } from "~~/app/utils/server/services/FlowService";
import { mockFlowRepository, mockBucketRepository, mockEntryRepository, mockTagRepository, mockTransactionManager } from "../helpers/mocks";
import type { IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { IBucketRepository } from "~~/app/utils/server/repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { ITagRepository } from "~~/app/utils/server/repositories/interfaces/ITagRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { Flow } from "~~/shared/types/repository/Flow";
import type { Bucket } from "~~/shared/types/repository/Bucket";
import type { Tag as RepositoryTag } from "~~/shared/types/repository/Tag";

describe("FlowService", () => {
	let flowRepository: IFlowRepository;
	let bucketRepository: IBucketRepository;
	let entryRepository: IEntryRepository;
	let tagRepository: ITagRepository;
	let transactionManager: ITransactionManager;
	let service: FlowService;

	const NOW_MS = Date.parse("2026-06-13T17:00:00.000Z");
	const NOW_S = Math.floor(NOW_MS / 1000);

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(NOW_MS));
		flowRepository = mockFlowRepository();
		bucketRepository = mockBucketRepository();
		entryRepository = mockEntryRepository();
		tagRepository = mockTagRepository();
		transactionManager = mockTransactionManager();
		service = new FlowService({ flowRepository, bucketRepository, entryRepository, tagRepository, transactionManager });
		vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([]);
		// Ownership checks pass by default; individual tests override to exercise rejections.
		vi.mocked(bucketRepository.getBucketById).mockImplementation(async (bucketId: number) => bucket({ id: bucketId }));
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
			expect(await service.newFlow(7, {})).toBe("rejected");
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("returns false when the provided code does not resolve to a bucket", async () => {
			vi.mocked(bucketRepository.getBucketByCode).mockResolvedValue(null);

			expect(await service.newFlow(7, { code: "ZZ" })).toBe("rejected");
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("returns false when the bucket id does not belong to the user", async () => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect(await service.newFlow(7, { timeBucketId: 10 })).toBe("rejected");
			expect(bucketRepository.getBucketById).toHaveBeenCalledWith(10, 7);
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("returns false when some requested tags do not belong to the user", async () => {
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]); // requested [9] but none resolved

			expect(await service.newFlow(7, { timeBucketId: 10, newTags: [9] })).toBe("rejected");
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("creates a brand new flow (with tags) when none is running", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);
			vi.mocked(flowRepository.createFlow).mockResolvedValue(77);

			const result = await service.newFlow(7, { timeBucketId: 10, description: "d", startTime: 2000, newTags: [9] });

			expect(result).toBe("success");
			expect(flowRepository.createFlow).toHaveBeenCalledWith({
				user_id: 7,
				time_bucket_id: 10,
				description: "d",
				start_time: 2000,
			});
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(77, [9]);
		});

		it("closes the running flow into an entry before starting the new one", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1, time_bucket_id: 5, description: "old", start_time: 1000 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 3 }]);
			vi.mocked(entryRepository.createEntry).mockResolvedValue(50);

			const result = await service.newFlow(7, { timeBucketId: 10, description: "new", newTags: [9] });

			expect(result).toBe("success");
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
			// Flow row is reused for the new flow.
			expect(flowRepository.updateFlow).toHaveBeenCalledWith(1, {
				description: "new",
				start_time: NOW_S,
				time_bucket_id: 10,
			});
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(1, [9]);
			expect(flowRepository.createFlow).not.toHaveBeenCalled();
		});

		it("restarts without banking an entry when the running flow has no elapsed time", async () => {
			// Two starts landing in the same second, or a flow that was started
			// with a future start time: there is no positive span to save, and a
			// zero- or negative-length entry would corrupt every duration summed
			// over it.
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1, start_time: NOW_S + 60 }));

			expect(await service.newFlow(7, { timeBucketId: 10 })).toBe("success");
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.updateFlow).toHaveBeenCalledWith(1, {
				description: "",
				start_time: NOW_S,
				time_bucket_id: 10,
			});
		});

		it("reports a conflict when the flow row cannot be inserted", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);
			vi.mocked(flowRepository.createFlow).mockResolvedValue(null);

			expect(await service.newFlow(7, { timeBucketId: 10 })).toBe("conflict");
		});
	});

	describe("replaceFlow", () => {
		it("returns false when neither a bucket id nor a code is provided", async () => {
			expect(await service.replaceFlow(7, {})).toBe("rejected");
		});

		it("returns false when the bucket id does not belong to the user", async () => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect(await service.replaceFlow(7, { timeBucketId: 10 })).toBe("rejected");
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});

		it("returns false when some requested tags do not belong to the user", async () => {
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]); // requested [9] but none resolved

			expect(await service.replaceFlow(7, { timeBucketId: 10, newTags: [9] })).toBe("rejected");
			expect(flowRepository.updateCurrentFlow).not.toHaveBeenCalled();
		});

		it("returns true and skips tag work when there is no current flow to update", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(null);

			const result = await service.replaceFlow(7, { timeBucketId: 10, newTags: [9] });

			expect(result).toBe("success");
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("replaces tags when no start time is given and new tags are non-empty", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);

			await service.replaceFlow(7, { timeBucketId: 10, newTags: [9] });

			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(5);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(5, [9]);
		});

		it("replaces tags (even with an empty list) when a start time is given", async () => {
			vi.mocked(flowRepository.updateCurrentFlow).mockResolvedValue(5);

			await service.replaceFlow(7, { timeBucketId: 10, startTime: 3000, newTags: [] });

			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(5);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(5, []);
		});
	});

	describe("splitFlow", () => {
		it("returns true and does nothing when there is no current flow", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);

			expect(await service.splitFlow(7, { splitTimestamp: 2000 })).toBe("success");
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.updateFlow).not.toHaveBeenCalled();
		});

		it("closes the elapsed portion into an entry and restarts the flow at the split point", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1, time_bucket_id: 5, description: "old", start_time: 1000 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 3 }]);
			vi.mocked(entryRepository.createEntry).mockResolvedValue(60);

			const result = await service.splitFlow(7, { splitTimestamp: 2000, timeBucketId: 10, description: "next" });

			expect(result).toBe("success");
			expect(entryRepository.createEntry).toHaveBeenCalledWith({
				user_id: 7,
				time_bucket_id: 5,
				description: "old",
				start_time: 1000,
				end_time: 2000,
			});
			expect(tagRepository.createEntryTags).toHaveBeenCalledWith(60, [3]);
			expect(flowRepository.updateFlow).toHaveBeenCalledWith(1, {
				description: "next",
				start_time: 2000,
				time_bucket_id: 10,
			});
		});

		it("returns false when the bucket id does not belong to the user", async () => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect(await service.splitFlow(7, { splitTimestamp: 2000, timeBucketId: 10 })).toBe("rejected");
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.updateFlow).not.toHaveBeenCalled();
		});

		it("rejects a split point at or before the flow's start", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1, start_time: 2000 }));

			expect(await service.splitFlow(7, { splitTimestamp: 2000 })).toBe("rejected");
			expect(await service.splitFlow(7, { splitTimestamp: 1999 })).toBe("rejected");
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			// The flow keeps running untouched rather than having its start
			// dragged backwards — moving a start is what replaceFlow is for.
			expect(flowRepository.updateFlow).not.toHaveBeenCalled();
		});

		it("derives the split point from splitTimeAgo when no timestamp is given", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1, time_bucket_id: 5 }));
			vi.mocked(entryRepository.createEntry).mockResolvedValue(60);

			await service.splitFlow(7, { splitTimeAgo: 300 });

			expect(entryRepository.createEntry).toHaveBeenCalledWith(
				expect.objectContaining({ end_time: NOW_S - 300 }),
			);
			// No new bucket resolved → keep the existing one.
			expect(flowRepository.updateFlow).toHaveBeenCalledWith(1, expect.objectContaining({ time_bucket_id: 5, start_time: NOW_S - 300 }));
		});
	});

	describe("stopFlow", () => {
		it("returns false when there is no current flow", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);

			expect(await service.stopFlow(7)).toBe("rejected");
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("writes the final entry, clears tags, and deletes the flow", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1, time_bucket_id: 5, description: "done", start_time: 1000 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 3 }]);
			vi.mocked(entryRepository.createEntry).mockResolvedValue(70);

			const result = await service.stopFlow(7);

			expect(result).toBe("success");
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

		it("still stops a flow with no elapsed time, without writing an entry", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1, start_time: NOW_S }));

			expect(await service.stopFlow(7)).toBe("success");
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(flowRepository.deleteCurrentFlow).toHaveBeenCalledWith(7);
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
			vi.mocked(tagRepository.getTagById).mockResolvedValue(null);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(false);
			expect(tagRepository.getTagById).toHaveBeenCalledWith(9, 7);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("returns false when the code does not resolve to a tag", async () => {
			vi.mocked(tagRepository.getTagByCode).mockResolvedValue(null);

			expect(await service.addTagToCurrentFlow(7, { code: "ZZZ" })).toBe(false);
			expect(tagRepository.getTagByCode).toHaveBeenCalledWith(7, "ZZZ");
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("returns false when there is no running flow", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue(tagRow());
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(false);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});

		it("adds the tag (resolved by id) to the running flow", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue(tagRow());
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([]);
			vi.mocked(tagRepository.createFlowTags).mockResolvedValue(true);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(true);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(1, [9]);
		});

		it("adds the tag (resolved by code) to the running flow", async () => {
			vi.mocked(tagRepository.getTagByCode).mockResolvedValue(tagRow({ id: 12, code: "REA" }));
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([]);
			vi.mocked(tagRepository.createFlowTags).mockResolvedValue(true);

			expect(await service.addTagToCurrentFlow(7, { code: "REA" })).toBe(true);
			expect(tagRepository.createFlowTags).toHaveBeenCalledWith(1, [12]);
		});

		it("is idempotent when the tag is already on the flow", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue(tagRow());
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(tagRepository.getFlowTagsByFlowId).mockResolvedValue([{ id: 1, flow_id: 1, tag_id: 9 }]);

			expect(await service.addTagToCurrentFlow(7, { tagId: 9 })).toBe(true);
			expect(tagRepository.createFlowTags).not.toHaveBeenCalled();
		});
	});

	describe("clearCurrentFlowTags", () => {
		it("returns false when there is no running flow", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(null);

			expect(await service.clearCurrentFlowTags(7)).toBe(false);
			expect(tagRepository.deleteFlowTagsByFlowId).not.toHaveBeenCalled();
		});

		it("clears all tags from the running flow", async () => {
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue(flow({ id: 1 }));
			vi.mocked(tagRepository.deleteFlowTagsByFlowId).mockResolvedValue(true);

			expect(await service.clearCurrentFlowTags(7)).toBe(true);
			expect(tagRepository.deleteFlowTagsByFlowId).toHaveBeenCalledWith(1);
		});
	});

	/**
	 * The lock is what makes the one-flow-per-user invariant hold; these assert
	 * the two properties that make it work rather than any particular query.
	 * The mocked transaction manager runs its callback inline, so "the lock was
	 * taken" and "it was taken first" are both observable through call order.
	 */
	describe("serialization", () => {
		/** Records the order the calls that matter arrive in, across repositories. */
		function traceCalls(): string[] {
			const trace: string[] = [];

			vi.mocked(transactionManager.run).mockImplementation((async (work: () => Promise<unknown>) => {
				trace.push("beginTransaction");
				return await work();
			}) as ITransactionManager["run"]);
			vi.mocked(flowRepository.lockUserFlows).mockImplementation(async () => { trace.push("lock"); });
			vi.mocked(flowRepository.getCurrentFlow).mockImplementation(async () => { trace.push("getCurrentFlow"); return null; });
			vi.mocked(bucketRepository.getBucketById).mockImplementation(async (bucketId: number) => {
				trace.push("getBucketById");
				return bucket({ id: bucketId });
			});
			vi.mocked(tagRepository.getTagById).mockImplementation(async () => { trace.push("getTagById"); return null; });

			return trace;
		}

		it.each([
			["newFlow", () => service.newFlow(7, { timeBucketId: 10 })],
			["replaceFlow", () => service.replaceFlow(7, { timeBucketId: 10 })],
			["splitFlow", () => service.splitFlow(7, { splitTimestamp: 2000 })],
			["stopFlow", () => service.stopFlow(7)],
			["addTagToCurrentFlow", () => service.addTagToCurrentFlow(7, { tagId: 9 })],
			["clearCurrentFlowTags", () => service.clearCurrentFlowTags(7)],
		])("%s locks the user before reading anything, inside a transaction", async (_name, call) => {
			const trace = traceCalls();

			await call();

			expect(trace[0]).toBe("beginTransaction");
			expect(trace[1]).toBe("lock");
			// Ownership checks are deliberately inside the lock too: a bucket
			// verified outside it is only known to have been the user's before
			// the transition began.
			expect(trace.slice(2)).not.toContain("lock");
		});
	});
});
