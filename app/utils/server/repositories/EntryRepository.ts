import type { Entry } from "~~/shared/types/repository/Entry";
import type { IEntryRepository } from "./interfaces/IEntryRepository";
import { db } from "~~/shared/db";
import { timeEntries } from "~~/shared/db/schema";
import { eq, and } from "drizzle-orm";

export class EntryRepository implements IEntryRepository {
    
    async getEntryById(entryId: number, userId: number): Promise<Entry | null> {
        const entry = await db
        .select()
        .from(timeEntries)
        .where(
            and(
                eq(timeEntries.id, entryId),
                eq(timeEntries.user_id, userId),
            ),
        );
        
        return entry.length > 0 ? entry[0]! : null;
    }
    
    async deleteEntryById(entryId: number, userId: number): Promise<boolean> {

        await db
            .delete(timeEntries)
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    eq(timeEntries.id, entryId)
                )
            );

        return true;
    }
}