import type { DashboardWidgetView } from "~~/shared/types/view/DashboardWidgetView";
import type {
    IDashboardWidgetService,
    SaveWidgetInput,
    SaveDashboardResult,
} from "./interfaces/IDashboardWidgetService";
import type { IDashboardWidgetRepository } from "../repositories/interfaces/IDashboardWidgetRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { DashboardWidget } from "~~/shared/types/repository/DashboardWidget";
import { isWidgetType, type WidgetType } from "~~/shared/widgets/catalog";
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

    private normalizeStoredConfig(widgetType: WidgetType, config: unknown): DashboardWidgetConfig | null {
        try {
            return normalizeWidgetConfig(widgetType, config, { canonicalizeLegacyDates: true });
        } catch (error) {
            if (error instanceof WidgetConfigError) {
                return null;
            }
            throw error;
        }
    }

    async getDashboardWidgets(userId: number): Promise<DashboardWidgetView[]> {
        const rows = await this.dashboardWidgetRepository.getWidgetsByUserId(userId);

        // An empty result means an empty dashboard — the default layout is seeded
        // once (at account creation, and via migration for pre-existing users),
        // not re-applied here, so a deliberately cleared dashboard stays cleared.
        // Skip rows whose type is no longer in the catalog (e.g. a retired widget)
        // and normalise stored configs so legacy or corrupted rows fall back to
        // defaults instead of crashing widgets on render.
        return rows.flatMap((row) => {
            if (!isWidgetType(row.widget_type)) return [];
            return [{
                Id: row.id,
                WidgetType: row.widget_type,
                Position: row.position,
                Config: this.normalizeStoredConfig(row.widget_type, row.config),
            }];
        });
    }

    async saveDashboardWidgets(userId: number, widgets: SaveWidgetInput[]): Promise<SaveDashboardResult> {
        if (!Array.isArray(widgets)) {
            return { Success: false, Message: "widgets must be an array" };
        }

        // Validate + normalise everything up front (fail fast, before any DB work).
        const rows: Omit<DashboardWidget, "id">[] = [];
        for (const [index, widget] of widgets.entries()) {
            if (widget == null || typeof widget !== "object" || Array.isArray(widget)) {
                return { Success: false, Message: `Invalid widget at position ${index}: expected an object` };
            }

            if (!isWidgetType(widget.widgetType)) {
                const label = typeof widget.widgetType === "string" ? widget.widgetType : typeof widget.widgetType;
                return { Success: false, Message: `Unknown widget type: ${label}` };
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

        // Replace-all: serialize concurrent saves per account, then clear the
        // user's widgets and re-insert in the new order inside one transaction.
        await this.transactionManager.run(async () => {
            await this.dashboardWidgetRepository.lockUserDashboard(userId);
            await this.dashboardWidgetRepository.deleteWidgetsByUserId(userId);
            await this.dashboardWidgetRepository.insertWidgets(rows);
        });

        return { Success: true, Message: "Dashboard saved" };
    }
}
