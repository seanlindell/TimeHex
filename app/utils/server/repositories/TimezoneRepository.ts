import { eq, and, lt, desc } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeZones, userTimezoneHistory } from "~~/shared/db/schema";
import type { ITimezoneRepository } from "./interfaces/ITimezoneRepository";
import type { Timezone } from "~~/shared/types/repository/Timezone";
import type { UserTimezoneHistory } from "~~/shared/types/repository/UserTimezoneHistory";

export class TimezoneRepository implements ITimezoneRepository {

    async getAllTimezones(): Promise<Timezone[]> {
        return await getDb()
            .select()
            .from(timeZones);
    }

    async getTimezoneByName(name: string): Promise<Timezone | null> {
        const result = await getDb()
            .select()
            .from(timeZones)
            .where(eq(timeZones.name, name));

        return result.length > 0 ? result[0]! : null;
    }

    async getMostRecentTimezoneNameBefore(userId: number, timestamp: number): Promise<string | null> {
        const result = await getDb()
            .select({
                timezoneName: timeZones.name,
            })
            .from(userTimezoneHistory)
            .leftJoin(timeZones, eq(userTimezoneHistory.timezone_id, timeZones.id))
            .where(
                and(
                    lt(userTimezoneHistory.changed_at, timestamp),
                    eq(userTimezoneHistory.user_id, userId),
                ),
            )
            // Changes saved in the same second (a change and its revert) tie
            // on the timestamp; the later row, the higher id, is the one in force.
            .orderBy(desc(userTimezoneHistory.changed_at), desc(userTimezoneHistory.id))
            .limit(1);

        return result.length > 0 ? result[0]!.timezoneName : null;
    }

    async createTimezoneHistory(history: Omit<UserTimezoneHistory, "id">): Promise<boolean> {
        await getDb()
            .insert(userTimezoneHistory)
            .values(history);

        return true;
    }

    async deleteTimezoneHistoryByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(userTimezoneHistory)
            .where(eq(userTimezoneHistory.user_id, userId));

        return true;
    }
}
