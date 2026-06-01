import type { Entry } from "~~/shared/types/service/Entry";
import type { EditEntryView } from "~~/shared/types/view/EditEntryView";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IEntryService } from "./interfaces/IEntryService";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";

interface EntryServiceDependencies {
  entryRepository: IEntryRepository;
  tagRepository: ITagRepository;
}

export class EntryService implements IEntryService {

    private entryRepository: IEntryRepository;
    private tagRepository: ITagRepository;

    constructor({ entryRepository, tagRepository }: EntryServiceDependencies) {
        this.entryRepository = entryRepository;
        this.tagRepository = tagRepository;
    }
    
    async getEntryById(entryId: number, userId: number): Promise<Entry | null> {
        const repositoryEntry = await this.entryRepository.getEntryById(entryId, userId);
        if (repositoryEntry == null) return null;

        return {
            Id: repositoryEntry.id,
            TimeBucketId: repositoryEntry.time_bucket_id,
            UserId: repositoryEntry.user_id,
            StartTime: repositoryEntry.start_time,
            EndTime: repositoryEntry.end_time,
            Description: repositoryEntry.description,
        }
    }
    
    async getEntryViewModelById(entryId: number, userId: number): Promise<EditEntryView | null> {
        const entry = await this.entryRepository.getEntryById(entryId, userId);
        if (entry == null) return null;
        
        const entryTags = await this.tagRepository.getEntryTagsByEntryId(entryId);
        
        return {
            Id: entry.id,
            StartTime: entry.start_time,
            EndTime: entry.end_time,
            Description: entry.description ?? undefined,
            TimeBucketId: entry.time_bucket_id,
            TagIds: entryTags.map((tag) => tag.tag_id)
        }
    }

    async deleteEntryById(entryId: number, userId: number): Promise<boolean> {
        const entry = await this.entryRepository.getEntryById(entryId, userId);
        if (entry == null) return false;

        const deleteEntryTagsResult = await this.tagRepository.deleteEntryTagsByEntryId(entryId);
        const deleteEntryResult = 
            deleteEntryTagsResult 
            && await this.entryRepository.deleteEntryById(entryId, userId);

        return deleteEntryTagsResult && deleteEntryResult;
    }
}
