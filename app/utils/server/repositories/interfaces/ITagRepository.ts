import type { EntryTag } from "~~/shared/types/repository/EntryTag";
import type { Tag } from "~~/shared/types/repository/Tag";

export interface ITagRepository {

    getAllTags(userId: number): Promise<Tag[]>;

    getEntryTagsByEntryId(entryId: number): Promise<EntryTag[]>;

    deleteEntryTagsByEntryId(entryId: number): Promise<boolean>;
}