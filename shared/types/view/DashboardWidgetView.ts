import type { WidgetType } from "~~/shared/widgets/catalog";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

export type DashboardWidgetView = {
    Id: number;
    WidgetType: WidgetType;
    Position: number;
    Config: DashboardWidgetConfig | null;
};
