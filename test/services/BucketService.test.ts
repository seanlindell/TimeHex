import { describe, it, expect, beforeEach, vi } from "vitest";
import { BucketService } from "~~/app/utils/server/services/BucketService";
import { mockBucketRepository, mockEntryRepository } from "../helpers/mocks";
import type { IBucketRepository } from "~~/app/utils/server/repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { Bucket as RepositoryBucket } from "~~/shared/types/repository/Bucket";

describe("BucketService", () => {
	let bucketRepository: IBucketRepository;
	let entryRepository: IEntryRepository;
	let service: BucketService;

	beforeEach(() => {
		bucketRepository = mockBucketRepository();
		entryRepository = mockEntryRepository();
		service = new BucketService({ bucketRepository, entryRepository });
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
			vi.mocked(entryRepository.getBucketTotalsByEndTimeRange).mockResolvedValue([
				{ time_bucket_id: 1, name: "Work", code: "W", color: "#f00", totalDuration: 3600 },
			]);

			const result = await service.getBucketTotals(7, 100, 200);

			expect(result).toEqual([
				{ TimeBucketId: 1, Name: "Work", Code: "W", Color: "#f00", TotalDuration: 3600 },
			]);
			expect(entryRepository.getBucketTotalsByEndTimeRange).toHaveBeenCalledTimes(1);
			expect(entryRepository.getBucketTotalsByEndTimeRange).toHaveBeenCalledWith(7, 100, 200);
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

			const result = await service.createBucket(7, "Work", "W", "#f00");

			expect(result).toBe(true);
			expect(bucketRepository.createBucket).toHaveBeenCalledWith({ name: "Work", code: "W", color: "#f00", user_id: 7 });
		});
	});

	describe("updateBucket", () => {
		it("returns false and does not update when the bucket is missing", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(null);

			expect(await service.updateBucket(1, 7, "n", "c", "#000")).toBe(false);
			expect(bucketRepository.updateBucket).not.toHaveBeenCalled();
		});

		it("returns false when the bucket belongs to another user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1, 999));

			expect(await service.updateBucket(1, 7, "n", "c", "#000")).toBe(false);
			expect(bucketRepository.updateBucket).not.toHaveBeenCalled();
		});

		it("updates the bucket when owned by the user", async () => {
			vi.mocked(bucketRepository.getBucketByIdUnscoped).mockResolvedValue(repoBucket(1));
			vi.mocked(bucketRepository.updateBucket).mockResolvedValue(true);

			const result = await service.updateBucket(1, 7, "New", "N", "#0f0");

			expect(result).toBe(true);
			expect(bucketRepository.updateBucket).toHaveBeenCalledTimes(1);
			expect(bucketRepository.updateBucket).toHaveBeenCalledWith(1, { name: "New", code: "N", color: "#0f0" });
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
});
