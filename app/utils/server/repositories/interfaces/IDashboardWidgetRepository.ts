import type { DashboardWidget } from "~~/shared/types/repository/DashboardWidget";

export interface IDashboardWidgetRepository {

    getWidgetsByUserId(userId: number): Promise<DashboardWidget[]>;

    deleteWidgetsByUserId(userId: number): Promise<void>;

    insertWidgets(widgets: Omit<DashboardWidget, "id">[]): Promise<void>;
}
