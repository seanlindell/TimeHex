import type { EntryTag } from "~~/shared/types/repository/EntryTag";
import type { FlowTag } from "~~/shared/types/repository/FlowTag";
import type { Tag } from "~~/shared/types/repository/Tag";

/** An entry-tag join carrying the tag's display columns, keyed by entry. */
export type EntryTagDetail = {
    entry_id: number;
    tag_id: number;
    name: string;
    code: string;
    color: string;
};

export interface ITagRepository {

    getAllTags(userId: number): Promise<Tag[]>;

    getTagById(tagId: number, userId: number): Promise<Tag | null>;

    getTagByIdUnscoped(tagId: number): Promise<Tag | null>;

    /** Returns null for missing or ambiguous codes. */
    getTagByCode(userId: number, code: string): Promise<Tag | null>;

    getTagsByIds(tagIds: number[], userId: number): Promise<Tag[]>;

    createTag(tag: Omit<Tag, "id">): Promise<boolean>;

    updateTag(tagId: number, fields: Pick<Tag, "name" | "code" | "color">): Promise<boolean>;

    deleteTagById(tagId: number): Promise<boolean>;

    getEntryTagsByEntryId(entryId: number): Promise<EntryTag[]>;

    getTagDetailsForEntryIds(entryIds: number[]): Promise<EntryTagDetail[]>;

    createEntryTags(entryId: number, tagIds: number[]): Promise<boolean>;

    deleteEntryTagsByEntryId(entryId: number): Promise<boolean>;

    deleteEntryTagsByTagId(tagId: number): Promise<boolean>;

    getFlowTagsByFlowId(flowId: number): Promise<FlowTag[]>;

    createFlowTags(flowId: number, tagIds: number[]): Promise<boolean>;

    deleteFlowTagsByFlowId(flowId: number): Promise<boolean>;

    deleteFlowTagsByTagId(tagId: number): Promise<boolean>;

    deleteEntryTagsByBucketId(bucketId: number, userId: number): Promise<boolean>;

    deleteEntryTagsByUserId(userId: number): Promise<boolean>;

    deleteFlowTagsByUserId(userId: number): Promise<boolean>;

    deleteTagsByUserId(userId: number): Promise<boolean>;
}
