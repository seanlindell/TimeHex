import type { Tag } from "~~/shared/types/service/Tag";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ITagService } from "./interfaces/ITagService";
import type { DayCacheService } from "./DayCacheService";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { WriteResult } from "./interfaces/WriteResult";
import { validateCatalogIdentity } from "~~/shared/utils/catalogValidation";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

interface TagServiceDependencies {
  tagRepository: ITagRepository;
  dayCacheService: DayCacheService;
  flowRepository: IFlowRepository;
}

export class TagService implements ITagService {

    private tagRepository: ITagRepository;
    private dayCacheService: DayCacheService;
    private flowRepository: IFlowRepository;

    constructor({ tagRepository, dayCacheService, flowRepository }: TagServiceDependencies) {
        this.tagRepository = tagRepository;
        this.dayCacheService = dayCacheService;
        this.flowRepository = flowRepository;
    }

    async getAllTags(userId: number): Promise<Tag[]> {
        const repositoryTags = await this.tagRepository.getAllTags(userId);

        return repositoryTags.map((repositoryTag) => ({
            Id: repositoryTag.id,
            Name: repositoryTag.name,
            Code: repositoryTag.code,
            Color: repositoryTag.color,
            UserId: repositoryTag.user_id,
        }));
    }

    async getTagById(tagId: number, userId: number): Promise<Tag | null> {
        if (parsePositiveInt32(tagId) == null) return null;
        const repositoryTag = await this.tagRepository.getTagById(tagId, userId);
        if (repositoryTag == null) return null;

        return {
            Id: repositoryTag.id,
            Name: repositoryTag.name,
            Code: repositoryTag.code,
            Color: repositoryTag.color,
            UserId: repositoryTag.user_id,
        };
    }

    // Tags carry the same name/code/color trio as buckets and goals, and are
    // held to the same rule; see BucketService.createBucket.
    async createTag(userId: number, name: unknown, code: unknown, color: unknown): Promise<WriteResult> {
        const { identity, error } = validateCatalogIdentity({ name, code, color });
        if (identity == null) return { success: false, error };

        const created = await this.tagRepository.createTag({
            name: identity.name,
            code: identity.code,
            color: identity.color,
            user_id: userId,
        });

        return created ? { success: true, error: null } : { success: false, error: "Tag not created." };
    }

    // An omitted field keeps the stored value, which the stored row passed to
    // the validator also supplies — along with the unchanged-value carve-out
    // that keeps a legacy row editable. See BucketService.updateBucket.
    async updateTag(tagId: number, userId: number, name?: unknown, code?: unknown, color?: unknown): Promise<WriteResult> {
        if (parsePositiveInt32(tagId) == null) {
            return { success: false, error: "Tag not found or not authorized." };
        }
        const existingTag = await this.tagRepository.getTagByIdUnscoped(tagId);
        if (existingTag == null || existingTag.user_id !== userId)
            return { success: false, error: "Tag not found or not authorized." };

        const { identity, error } = validateCatalogIdentity(
            { name, code, color },
            { name: existingTag.name, code: existingTag.code, color: existingTag.color },
        );
        if (identity == null) return { success: false, error };

        const updated = await this.tagRepository.updateTag(tagId, {
            name: identity.name,
            code: identity.code,
            color: identity.color,
        });

        return updated ? { success: true, error: null } : { success: false, error: "Tag not updated." };
    }

    async deleteTag(tagId: number, userId: number): Promise<boolean> {
        if (parsePositiveInt32(tagId) == null) return false;
        const existingTag = await this.tagRepository.getTagByIdUnscoped(tagId);
        if (existingTag == null || existingTag.user_id !== userId) return false;

        // Serialize with entry writes, then with timer-only tag changes. Tags
        // do not affect scores, so no cache invalidation is needed.
        await this.dayCacheService.read(userId, async () => {
            await this.flowRepository.getCurrentFlowForUpdate(userId);
            await this.tagRepository.deleteEntryTagsByTagId(tagId);
            await this.tagRepository.deleteFlowTagsByTagId(tagId);
            await this.tagRepository.deleteTagById(tagId);
        });

        return true;
    }
}
