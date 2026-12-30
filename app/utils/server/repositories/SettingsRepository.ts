import { eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { settings, timeZones, users } from "~~/shared/db/schema";
import type { ISettingsRepository, UserTimezone, UserSettingsView } from "./interfaces/ISettingsRepository";
import type { Settings } from "~~/shared/types/repository/Settings";

export class SettingsRepository implements ISettingsRepository {

    async getSettingsByUserIdForUpdate(userId: number): Promise<Settings | null> {
        const result = await getDb()
            .select()
            .from(settings)
            .where(eq(settings.user_id, userId))
            .for("update");

        return result[0] ?? null;
    }

    async getSettingsByUserId(userId: number): Promise<Settings | null> {
        const result = await getDb()
            .select()
            .from(settings)
            .where(eq(settings.user_id, userId));

        return result.length > 0 ? result[0]! : null;
    }

    async getUserTimezone(userId: number): Promise<UserTimezone | null> {
        const result = await getDb()
            .select({
                timezoneId: settings.timezone_id,
                timezoneName: timeZones.name,
            })
            .from(settings)
            .leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
            .where(eq(settings.user_id, userId));

        return result.length > 0 ? result[0]! : null;
    }

    async getUserSettingsView(userId: number): Promise<UserSettingsView | null> {
        const result = await getDb()
            .select({
                username: users.username,
                email: users.email,
                emailVerified: users.email_verified,
                timezone_id: settings.timezone_id,
                entry_fill_type: settings.entry_fill_type,
                goal_percentage_calculation_type: settings.goal_percentage_calculation_type,
                day_completion_style: settings.day_completion_style,
                forgotten_timer_hours: settings.forgotten_timer_hours,
                clock_format: settings.clock_format,
            })
            .from(settings)
            .leftJoin(users, eq(settings.user_id, users.id))
            .where(eq(settings.user_id, userId));

        return result.length > 0 ? result[0]! : null;
    }

    async createSettings(newSettings: Omit<Settings, "id" | "goal_percentage_calculation_type" | "day_completion_style" | "forgotten_timer_hours" | "clock_format">): Promise<boolean> {
        await getDb()
            .insert(settings)
            .values(newSettings);

        return true;
    }

    async updateSettings(
        userId: number,
        fields: Partial<Pick<Settings, "timezone_id" | "entry_fill_type" | "goal_percentage_calculation_type" | "day_completion_style" | "forgotten_timer_hours" | "clock_format">>,
    ): Promise<boolean> {
        await getDb()
            .update(settings)
            .set(fields)
            .where(eq(settings.user_id, userId));

        return true;
    }

    async deleteSettingsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(settings)
            .where(eq(settings.user_id, userId));

        return true;
    }
}
