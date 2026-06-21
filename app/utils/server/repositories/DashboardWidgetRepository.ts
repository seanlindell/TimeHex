import { asc, eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { dashboardWidgets } from "~~/shared/db/schema";
import type { IDashboardWidgetRepository } from "./interfaces/IDashboardWidgetRepository";
import type { DashboardWidget } from "~~/shared/types/repository/DashboardWidget";

export class DashboardWidgetRepository implements IDashboardWidgetRepository {

    async getWidgetsByUserId(userId: number): Promise<DashboardWidget[]> {
        return await getDb()
            .select()
            .from(dashboardWidgets)
            .where(eq(dashboardWidgets.user_id, userId))
            .orderBy(asc(dashboardWidgets.position));
    }

    async deleteWidgetsByUserId(userId: number): Promise<void> {
        await getDb()
            .delete(dashboardWidgets)
            .where(eq(dashboardWidgets.user_id, userId));
    }

    async insertWidgets(widgets: Omit<DashboardWidget, "id">[]): Promise<void> {
        if (widgets.length === 0) return;

        await getDb()
            .insert(dashboardWidgets)
            .values(widgets);
    }
}
