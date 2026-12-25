import { eq, and, inArray, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { tags, entryTags, flowTags, timeEntries, timeFlows } from "~~/shared/db/schema";
import type { ITagRepository, EntryTagDetail } from "./interfaces/ITagRepository";
import type { Tag } from "~~/shared/types/repository/Tag";
import type { EntryTag } from "~~/shared/types/repository/EntryTag";
import type { FlowTag } from "~~/shared/types/repository/FlowTag";

export class TagRepository implements ITagRepository {

    async getAllTags(userId: number): Promise<Tag[]> {
        return await getDb()
            .select()
            .from(tags)
            .where(eq(tags.user_id, userId));
    }

    async getTagById(tagId: number, userId: number): Promise<Tag | null> {
        const result = await getDb()
            .select()
            .from(tags)
            .where(
                and(
                    eq(tags.id, tagId),
                    eq(tags.user_id, userId),
                ),
            );

        return result.length > 0 ? result[0]! : null;
    }

    async getTagByIdUnscoped(tagId: number): Promise<Tag | null> {
        const result = await getDb()
            .select()
            .from(tags)
            .where(eq(tags.id, tagId));

        return result.length > 0 ? result[0]! : null;
    }

    async getTagByCode(userId: number, code: string): Promise<Tag | null> {
        const result = await getDb()
            .select()
            .from(tags)
            .where(
                and(
                    eq(tags.user_id, userId),
                    eq(tags.code, code),
                ),
            )
            .limit(2);

        // 0006 derived codes from name prefixes. A collision needs an explicit ID.
        return result.length === 1 ? result[0]! : null;
    }

    async getTagsByIds(tagIds: number[], userId: number): Promise<Tag[]> {
        if (tagIds.length === 0) return [];

        return await getDb()
            .select()
            .from(tags)
            .where(
                and(
                    inArray(tags.id, tagIds),
                    eq(tags.user_id, userId),
                ),
            );
    }

    async createTag(tag: Omit<Tag, "id">): Promise<boolean> {
        await getDb()
            .insert(tags)
            .values(tag);

        return true;
    }

    async updateTag(tagId: number, fields: Pick<Tag, "name" | "code" | "color">): Promise<boolean> {
        await getDb()
            .update(tags)
            .set(fields)
            .where(eq(tags.id, tagId));

        return true;
    }

    async deleteTagById(tagId: number): Promise<boolean> {
        await getDb()
            .delete(tags)
            .where(eq(tags.id, tagId));

        return true;
    }

    async getEntryTagsByEntryId(entryId: number): Promise<EntryTag[]> {
        return await getDb()
            .select()
            .from(entryTags)
            .where(eq(entryTags.entry_id, entryId));
    }

    async getTagDetailsForEntryIds(entryIds: number[]): Promise<EntryTagDetail[]> {
        if (entryIds.length === 0) return [];

        return await getDb()
            .select({
                entry_id: entryTags.entry_id,
                tag_id: tags.id,
                name: tags.name,
                code: tags.code,
                color: tags.color,
            })
            .from(entryTags)
            .innerJoin(tags, eq(entryTags.tag_id, tags.id))
            // One array parameter even for imports beyond PostgreSQL's 65,535 bind limit.
            .where(sql`${entryTags.entry_id} = ANY(${sql.param(entryIds)}::integer[])`);
    }

    async createEntryTags(entryId: number, tagIds: number[]): Promise<boolean> {
        if (tagIds.length === 0) return true;

        await getDb()
            .insert(entryTags)
            .values(
                tagIds.map((tagId) => ({
                    entry_id: entryId,
                    tag_id: tagId,
                })),
            );

        return true;
    }

    async deleteEntryTagsByEntryId(entryId: number): Promise<boolean> {
        await getDb()
            .delete(entryTags)
            .where(eq(entryTags.entry_id, entryId));

        return true;
    }

    async deleteEntryTagsByTagId(tagId: number): Promise<boolean> {
        await getDb()
            .delete(entryTags)
            .where(eq(entryTags.tag_id, tagId));

        return true;
    }

    async getFlowTagsByFlowId(flowId: number): Promise<FlowTag[]> {
        return await getDb()
            .select()
            .from(flowTags)
            .where(eq(flowTags.flow_id, flowId));
    }

    async createFlowTags(flowId: number, tagIds: number[]): Promise<boolean> {
        if (tagIds.length === 0) return true;

        await getDb()
            .insert(flowTags)
            .values(
                tagIds.map((tagId) => ({
                    flow_id: flowId,
                    tag_id: tagId,
                })),
            );

        return true;
    }

    async deleteFlowTagsByFlowId(flowId: number): Promise<boolean> {
        await getDb()
            .delete(flowTags)
            .where(eq(flowTags.flow_id, flowId));

        return true;
    }

    async deleteFlowTagsByTagId(tagId: number): Promise<boolean> {
        await getDb()
            .delete(flowTags)
            .where(eq(flowTags.tag_id, tagId));

        return true;
    }

    async deleteEntryTagsByBucketId(bucketId: number, userId: number): Promise<boolean> {
        await getDb()
            .delete(entryTags)
            .where(
                inArray(
                    entryTags.entry_id,
                    getDb()
                        .select({ id: timeEntries.id })
                        .from(timeEntries)
                        .where(
                            and(
                                eq(timeEntries.time_bucket_id, bucketId),
                                eq(timeEntries.user_id, userId),
                            ),
                        ),
                ),
            );

        return true;
    }

    async deleteEntryTagsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(entryTags)
            .where(
                inArray(
                    entryTags.entry_id,
                    getDb()
                        .select({ id: timeEntries.id })
                        .from(timeEntries)
                        .where(eq(timeEntries.user_id, userId)),
                ),
            );

        return true;
    }

    async deleteFlowTagsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(flowTags)
            .where(
                inArray(
                    flowTags.flow_id,
                    getDb()
                        .select({ id: timeFlows.id })
                        .from(timeFlows)
                        .where(eq(timeFlows.user_id, userId)),
                ),
            );

        return true;
    }

    async deleteTagsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(tags)
            .where(eq(tags.user_id, userId));

        return true;
    }
}
