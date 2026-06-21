import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

export type DashboardWidget = {
    id: number;
    user_id: number;
    widget_type: string;
    position: number;
    config: DashboardWidgetConfig | null;
};
