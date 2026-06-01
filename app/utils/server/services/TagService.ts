import type { Tag } from "~~/shared/types/service/Tag";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ITagService } from "./interfaces/ITagService";

interface TagServiceDependencies {
  tagRepository: ITagRepository;
}

export class TagService implements ITagService {

    private tagRepository: ITagRepository;

    constructor({ tagRepository }: TagServiceDependencies) {
        this.tagRepository = tagRepository;
    }
    
    async getAllTags(userId: number): Promise<Tag[]> {
        const repositoryTags = await this.tagRepository.getAllTags(userId);

        return repositoryTags.map((repositoryTag) => ({
            Id: repositoryTag.id,
            Name: repositoryTag.name,
            Color: repositoryTag.color,
            UserId: repositoryTag.user_id
        }));
    }
}