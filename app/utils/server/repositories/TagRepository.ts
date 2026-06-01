import { eq } from "drizzle-orm";
import { db } from "~~/shared/db";
import { tags, entryTags } from "~~/shared/db/schema";
import type { ITagRepository } from "./interfaces/ITagRepository";
import type { Tag } from "~~/shared/types/repository/Tag";
import type { EntryTag } from "~~/shared/types/repository/EntryTag";

export class TagRepository implements ITagRepository {
    
    async getAllTags(userId: number): Promise<Tag[]> {
        const allTags = await db
            .select()
            .from(tags)
            .where(
                eq(tags.user_id, userId)
            );
        
        return allTags.length > 0 ? allTags : [];
    }

    async getEntryTagsByEntryId(entryId: number): Promise<EntryTag[]> {
        const tags = await db
            .select()
            .from(entryTags)
            .where(
                eq(entryTags.entry_id, entryId)
            );
        
        return tags.length > 0 ? tags : [];
    }
    
    async deleteEntryTagsByEntryId(entryId: number): Promise<boolean> {
        await db
            .delete(entryTags)
            .where(
                eq(entryTags.entry_id, entryId)
            );

        return true;
    }
}