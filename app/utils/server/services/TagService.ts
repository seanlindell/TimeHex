import type { Tag } from "~~/shared/types/service/Tag";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ITagService } from "./interfaces/ITagService";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { isHexColor } from "~~/shared/utils/color";

interface TagServiceDependencies {
  tagRepository: ITagRepository;
  transactionManager: ITransactionManager;
}

export class TagService implements ITagService {

    private tagRepository: ITagRepository;
    private transactionManager: ITransactionManager;

    constructor({ tagRepository, transactionManager }: TagServiceDependencies) {
        this.tagRepository = tagRepository;
        this.transactionManager = transactionManager;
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

    async createTag(userId: number, name: string, code: string, color: string): Promise<boolean> {
        if (!isHexColor(color)) return false;

        return await this.tagRepository.createTag({
            name: name,
            code: code,
            color: color,
            user_id: userId,
        });
    }

    // An omitted color keeps the stored one, like the other two fields, so only
    // a color the caller actually sent is checked — and the stored one is
    // allowed back unchanged, so a legacy color a client read out and posted
    // back does not strand the record. See BucketService.updateBucket.
    async updateTag(tagId: number, userId: number, name?: string, code?: string, color?: string): Promise<boolean> {
        const existingTag = await this.tagRepository.getTagByIdUnscoped(tagId);
        if (existingTag == null || existingTag.user_id !== userId) return false;
        if (color != null && !isHexColor(color) && color !== existingTag.color) return false;

        return await this.tagRepository.updateTag(tagId, {
            name: name ?? existingTag.name,
            code: code ?? existingTag.code,
            color: color ?? existingTag.color,
        });
    }

    async deleteTag(tagId: number, userId: number): Promise<boolean> {
        const existingTag = await this.tagRepository.getTagByIdUnscoped(tagId);
        if (existingTag == null || existingTag.user_id !== userId) return false;

        await this.transactionManager.run(async () => {
            await this.tagRepository.deleteEntryTagsByTagId(tagId);
            await this.tagRepository.deleteFlowTagsByTagId(tagId);
            await this.tagRepository.deleteTagById(tagId);
        });

        return true;
    }
}
