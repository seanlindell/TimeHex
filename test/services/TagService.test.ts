import { describe, it, expect, beforeEach, vi } from "vitest";
import { TagService } from "~~/app/utils/server/services/TagService";
import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import { mockDayRecordRepository, mockFlowRepository, mockTimezoneService, mockTagRepository, mockTransactionManager } from "../helpers/mocks";
import type { ITagRepository } from "~~/app/utils/server/repositories/interfaces/ITagRepository";
import type { Tag as RepositoryTag } from "~~/shared/types/repository/Tag";

describe("TagService", () => {
	let tagRepository: ITagRepository;
	let service: TagService;
	const flowRepository = mockFlowRepository();
	const dayRecordRepository = mockDayRecordRepository();

	beforeEach(() => {
		tagRepository = mockTagRepository();
		const dayCacheService = new DayCacheService({ dayRecordRepository, transactionManager: mockTransactionManager(), timezoneService: mockTimezoneService() });
		service = new TagService({ tagRepository, flowRepository, dayCacheService });
	});

	const repoTag = (id: number): RepositoryTag => ({
		id,
		name: `Tag ${id}`,
		code: `T${id}`,
		color: "#abc",
		user_id: 7,
	});

	describe("getAllTags", () => {
		it("maps repository rows to service models", async () => {
			vi.mocked(tagRepository.getAllTags).mockResolvedValue([repoTag(1), repoTag(2)]);

			const result = await service.getAllTags(7);

			expect(result).toEqual([
				{ Id: 1, Name: "Tag 1", Code: "T1", Color: "#abc", UserId: 7 },
				{ Id: 2, Name: "Tag 2", Code: "T2", Color: "#abc", UserId: 7 },
			]);
			expect(tagRepository.getAllTags).toHaveBeenCalledTimes(1);
			expect(tagRepository.getAllTags).toHaveBeenCalledWith(7);
		});

		it("returns an empty array when there are no tags", async () => {
			vi.mocked(tagRepository.getAllTags).mockResolvedValue([]);

			expect(await service.getAllTags(7)).toEqual([]);
		});
	});

	describe("getTagById", () => {
		it("returns null when the tag does not exist", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue(null);

			expect(await service.getTagById(1, 7)).toBeNull();
			expect(tagRepository.getTagById).toHaveBeenCalledWith(1, 7);
		});

		it("maps the tag to a service model when found", async () => {
			vi.mocked(tagRepository.getTagById).mockResolvedValue(repoTag(5));

			expect(await service.getTagById(5, 7)).toEqual({ Id: 5, Name: "Tag 5", Code: "T5", Color: "#abc", UserId: 7 });
		});
	});

	describe("createTag", () => {
		it("forwards the new tag to the repository and returns its result", async () => {
			vi.mocked(tagRepository.createTag).mockResolvedValue(true);

			const result = await service.createTag(7, "Work", "WOR", "#ff0000");

			expect(result).toEqual({ success: true, error: null });
			expect(tagRepository.createTag).toHaveBeenCalledTimes(1);
			expect(tagRepository.createTag).toHaveBeenCalledWith({ name: "Work", code: "WOR", color: "#ff0000", user_id: 7 });
		});

		// Tags are held to the same rule as buckets and goals; the cases are
		// covered field by field in the BucketService and shared-rule specs.
		it.each([
			["", "WOR", "#ff0000", "Name is required."],
			["Work", "wo", "#ff0000", "Code must be 3 or 4 letters or digits, such as WRK."],
			["Work", "WOR", "#f4a2b", "Color must be a six-digit hex value such as #4f46e5."],
		])("rejects (%s, %s, %s) with a message naming the field", async (name, code, color, error) => {
			expect(await service.createTag(7, name, code, color)).toEqual({ success: false, error });
			expect(tagRepository.createTag).not.toHaveBeenCalled();
		});

		it("trims the name, upper-cases the code and expands shorthand color", async () => {
			vi.mocked(tagRepository.createTag).mockResolvedValue(true);

			expect(await service.createTag(7, " Work ", "wor", "#f00")).toEqual({ success: true, error: null });
			expect(tagRepository.createTag).toHaveBeenCalledWith({ name: "Work", code: "WOR", color: "#ff0000", user_id: 7 });
		});
	});

	describe("updateTag", () => {
		it("rejects the edit and does not update when the tag is missing", async () => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue(null);

			expect(await service.updateTag(1, 7, "New", "NEW", "#000000")).toEqual({
				success: false,
				error: "Tag not found or not authorized.",
			});
			expect(tagRepository.updateTag).not.toHaveBeenCalled();
		});

		it("rejects the edit and does not update when the tag belongs to another user", async () => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue({ ...repoTag(1), user_id: 999 });

			expect(await service.updateTag(1, 7, "New", "NEW", "#000000")).toEqual({
				success: false,
				error: "Tag not found or not authorized.",
			});
			expect(tagRepository.updateTag).not.toHaveBeenCalled();
		});

		it("updates the tag when owned by the user", async () => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue(repoTag(1));
			vi.mocked(tagRepository.updateTag).mockResolvedValue(true);

			const result = await service.updateTag(1, 7, "New", "NEW", "#00ff00");

			expect(result).toEqual({ success: true, error: null });
			expect(tagRepository.updateTag).toHaveBeenCalledTimes(1);
			expect(tagRepository.updateTag).toHaveBeenCalledWith(1, { name: "New", code: "NEW", color: "#00ff00" });
		});

		it.each([
			["", "NEW", "#00ff00", "Name is required."],
			["New", "N", "#00ff00", "Code must be 3 or 4 letters or digits, such as WRK."],
			["New", "NEW", "#f4a2b", "Color must be a six-digit hex value such as #4f46e5."],
		])("rejects (%s, %s, %s) exactly as create does", async (name, code, color, error) => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue(repoTag(1));

			expect(await service.updateTag(1, 7, name, code, color)).toEqual({ success: false, error });
			expect(tagRepository.updateTag).not.toHaveBeenCalled();
		});

		// Rows written before the check are not rewritten, so renaming one has to
		// keep working even though its stored code and color would be refused today.
		it("accepts the stored code and color back unchanged", async () => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue({ ...repoTag(1), code: "T1", color: "#f4a2b" });
			vi.mocked(tagRepository.updateTag).mockResolvedValue(true);

			expect(await service.updateTag(1, 7, "New", "T1", "#f4a2b")).toEqual({ success: true, error: null });
			expect(tagRepository.updateTag).toHaveBeenCalledWith(1, { name: "New", code: "T1", color: "#f4a2b" });
		});

		// The edit endpoint's fields are all optional; an omitted one means
		// "leave it alone", not "store nothing" — and an omitted legacy value is
		// as exempt as one posted back unchanged.
		it("keeps the stored values when a field is not sent", async () => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue({ ...repoTag(1), code: "T1" });
			vi.mocked(tagRepository.updateTag).mockResolvedValue(true);

			expect(await service.updateTag(1, 7, "New")).toEqual({ success: true, error: null });
			// The stored `#abc` comes back as the same color in its stored
			// spelling: an edit normalizes what it touches.
			expect(tagRepository.updateTag).toHaveBeenCalledWith(1, { name: "New", code: "T1", color: "#aabbcc" });
		});
	});

	describe("deleteTag", () => {
		it("returns false and deletes nothing when the tag is missing", async () => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue(null);

			expect(await service.deleteTag(1, 7)).toBe(false);
			expect(tagRepository.deleteEntryTagsByTagId).not.toHaveBeenCalled();
			expect(tagRepository.deleteFlowTagsByTagId).not.toHaveBeenCalled();
			expect(tagRepository.deleteTagById).not.toHaveBeenCalled();
		});

		it("returns false when the tag belongs to another user", async () => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue({ ...repoTag(1), user_id: 999 });

			expect(await service.deleteTag(1, 7)).toBe(false);
			expect(tagRepository.deleteTagById).not.toHaveBeenCalled();
		});

		it("removes entry tags, flow tags, and the tag itself when owned", async () => {
			vi.mocked(tagRepository.getTagByIdUnscoped).mockResolvedValue(repoTag(1));

			const result = await service.deleteTag(1, 7);

			expect(result).toBe(true);
			expect(dayRecordRepository.lockUserCache).toHaveBeenCalledWith(7);
			expect(flowRepository.getCurrentFlowForUpdate).toHaveBeenCalledWith(7);
			expect(dayRecordRepository.invalidateCache).not.toHaveBeenCalled();
			expect(tagRepository.deleteEntryTagsByTagId).toHaveBeenCalledTimes(1);
			expect(tagRepository.deleteEntryTagsByTagId).toHaveBeenCalledWith(1);
			expect(tagRepository.deleteFlowTagsByTagId).toHaveBeenCalledTimes(1);
			expect(tagRepository.deleteTagById).toHaveBeenCalledTimes(1);
			expect(tagRepository.deleteTagById).toHaveBeenCalledWith(1);
		});
	});
});
