import type { DashboardWidgetView } from "~~/shared/types/view/DashboardWidgetView";
import type {
    IDashboardWidgetService,
    SaveWidgetInput,
    SaveDashboardResult,
} from "./interfaces/IDashboardWidgetService";
import type { IDashboardWidgetRepository } from "../repositories/interfaces/IDashboardWidgetRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { DashboardWidget } from "~~/shared/types/repository/DashboardWidget";
import { DEFAULT_DASHBOARD, isWidgetType, type WidgetType } from "~~/shared/widgets/catalog";
import { normalizeWidgetConfig, WidgetConfigError, type DashboardWidgetConfig } from "~~/shared/widgets/config";

interface DashboardWidgetServiceDependencies {
    dashboardWidgetRepository: IDashboardWidgetRepository;
    transactionManager: ITransactionManager;
}

export class DashboardWidgetService implements IDashboardWidgetService {

    private dashboardWidgetRepository: IDashboardWidgetRepository;
    private transactionManager: ITransactionManager;

    constructor({ dashboardWidgetRepository, transactionManager }: DashboardWidgetServiceDependencies) {
        this.dashboardWidgetRepository = dashboardWidgetRepository;
        this.transactionManager = transactionManager;
    }

    async getDashboardWidgets(userId: number): Promise<DashboardWidgetView[]> {
        const rows = await this.dashboardWidgetRepository.getWidgetsByUserId(userId);

        if (rows.length === 0) {
            // Lazy default: a user who has never customised sees the default layout.
            // It is NOT persisted — their first save writes the real rows. This keeps
            // existing users working with no data backfill.
            return DEFAULT_DASHBOARD.map((widgetType, index) => ({
                Id: 0,
                WidgetType: widgetType,
                Position: index,
                Config: null,
            }));
        }

        // Skip rows whose type is no longer in the catalog (e.g. a retired widget).
        return rows
            .filter((row) => isWidgetType(row.widget_type))
            .map((row) => ({
                Id: row.id,
                WidgetType: row.widget_type as WidgetType,
                Position: row.position,
                Config: row.config,
            }));
    }

    async saveDashboardWidgets(userId: number, widgets: SaveWidgetInput[]): Promise<SaveDashboardResult> {
        // Validate + normalise everything up front (fail fast, before any DB work).
        const rows: Omit<DashboardWidget, "id">[] = [];
        for (const [index, widget] of widgets.entries()) {
            if (!isWidgetType(widget.widgetType)) {
                return { Success: false, Message: `Unknown widget type: ${widget.widgetType}` };
            }

            let config: DashboardWidgetConfig | null;
            try {
                config = normalizeWidgetConfig(widget.widgetType, widget.config);
            } catch (error) {
                if (error instanceof WidgetConfigError) {
                    return { Success: false, Message: error.message };
                }
                throw error;
            }

            rows.push({
                user_id: userId,
                widget_type: widget.widgetType,
                position: index,
                config,
            });
        }

        // Replace-all: clear the user's widgets and re-insert in the new order.
        // Two dependent writes → one transaction.
        await this.transactionManager.run(async () => {
            await this.dashboardWidgetRepository.deleteWidgetsByUserId(userId);
            await this.dashboardWidgetRepository.insertWidgets(rows);
        });

        return { Success: true, Message: "Dashboard saved" };
    }
}
