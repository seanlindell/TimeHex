import type { TimezoneHistoryRow } from "~~/shared/types/repository/TimezoneHistoryRow";
import { eq, asc, inArray } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeZones, userTimezoneHistory } from "~~/shared/db/schema";
import type { ITimezoneRepository } from "./interfaces/ITimezoneRepository";
import type { Timezone } from "~~/shared/types/repository/Timezone";
import type { UserTimezoneHistory } from "~~/shared/types/repository/UserTimezoneHistory";
import { canonicalTimezoneName, resolveIANATimezone } from "~~/shared/utils/timezoneNames";

export class TimezoneRepository implements ITimezoneRepository {

    async getAllTimezones(): Promise<Timezone[]> {
        return await getDb()
            .select()
            .from(timeZones)
            .orderBy(asc(timeZones.name));
    }

    async getTimezoneById(id: number): Promise<Timezone | null> {
        const [timezone] = await getDb().select().from(timeZones).where(eq(timeZones.id, id));
        return timezone ?? null;
    }

    async getTimezoneByName(name: string): Promise<Timezone | null> {
        const requested = name.trim();
        const recognized = resolveIANATimezone(requested);
        if (recognized == null) return null;

        // Check the requested name first so ICU's preferred spelling cannot
        // substitute a different zone for a catalog name.
        const candidates = [...new Set([canonicalTimezoneName(requested), canonicalTimezoneName(recognized)])];
        const result = await getDb()
            .select()
            .from(timeZones)
            .where(inArray(timeZones.name, candidates));

        return candidates.map((candidate) => result.find((zone) => zone.name === candidate)).find(Boolean) ?? null;
    }

    async getTimezoneHistory(userId: number): Promise<TimezoneHistoryRow[]> {
        return await getDb()
            .select({ changed_at: userTimezoneHistory.changed_at, zone: timeZones.name })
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
