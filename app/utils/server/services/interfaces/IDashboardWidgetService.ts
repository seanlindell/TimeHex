import type { DashboardWidgetView } from "~~/shared/types/view/DashboardWidgetView";

/** One widget instance as posted by the frontend when saving the layout. */
export type SaveWidgetInput = {
    widgetType: string;
    config?: unknown;
};

/** Result of a dashboard save (developer-facing `Message`). */
export type SaveDashboardResult = {
    Success: boolean;
    Message: string;
};

export interface IDashboardWidgetService {
    getDashboardWidgets(userId: number): Promise<DashboardWidgetView[]>;

    saveDashboardWidgets(userId: number, widgets: SaveWidgetInput[]): Promise<SaveDashboardResult>;
}
