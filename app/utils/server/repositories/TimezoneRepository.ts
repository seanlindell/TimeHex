import { eq, asc } from "drizzle-orm";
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

    async getTimezoneHistory(userId: number): Promise<{ ChangedAt: number; Zone: string }[]> {
        return await getDb()
            .select({ ChangedAt: userTimezoneHistory.changed_at, Zone: timeZones.name })
            .from(userTimezoneHistory)
            .innerJoin(timeZones, eq(userTimezoneHistory.timezone_id, timeZones.id))
            .where(eq(userTimezoneHistory.user_id, userId))
            .orderBy(asc(userTimezoneHistory.changed_at), asc(userTimezoneHistory.id));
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
