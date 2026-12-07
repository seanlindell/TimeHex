import { describe, it, expect, beforeEach, vi } from "vitest";
import { DateTime } from "luxon";
import { DashboardWidgetService } from "~~/app/utils/server/services/DashboardWidgetService";
import {
	mockDashboardWidgetRepository,
	mockTransactionManager,
} from "../helpers/mocks";
import type { IDashboardWidgetRepository } from "~~/app/utils/server/repositories/interfaces/IDashboardWidgetRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { DashboardWidget } from "~~/shared/types/repository/DashboardWidget";
import { isWidgetType } from "~~/shared/widgets/catalog";
import { MAX_MONTHS_AGO, type DashboardWidgetConfig } from "~~/shared/widgets/config";
import { DEFAULT_DATE_RANGE, resolveDateRange, type DateRangeConfig } from "~~/shared/widgets/dateRange";
import { monthFromNow, monthRange } from "~~/shared/reports/monthRange";

describe("DashboardWidgetService", () => {
	let dashboardWidgetRepository: IDashboardWidgetRepository;
	let transactionManager: ITransactionManager;
	let service: DashboardWidgetService;

	beforeEach(() => {
		dashboardWidgetRepository = mockDashboardWidgetRepository();
		transactionManager = mockTransactionManager();
		service = new DashboardWidgetService({
			dashboardWidgetRepository,
			transactionManager,
		});
	});

	describe("getDashboardWidgets", () => {
		it("returns an empty array when the user has no widgets (cleared dashboards stay cleared)", async () => {
			vi.mocked(dashboardWidgetRepository.getWidgetsByUserId).mockResolvedValue(
				[],
			);

			expect(await service.getDashboardWidgets(7)).toEqual([]);
		});

		it("maps rows to views, preserving order and config", async () => {
			const rows: DashboardWidget[] = [
				{
					id: 1,
					user_id: 7,
					widget_type: "current-flow",
					position: 0,
					config: null,
				},
				{
					id: 2,
					user_id: 7,
					widget_type: "bucket-totals",
					position: 1,
					config: { type: "bucket-totals", monthsAgo: 2 },
				},
			];
			vi.mocked(dashboardWidgetRepository.getWidgetsByUserId).mockResolvedValue(
				rows,
			);

			expect(await service.getDashboardWidgets(7)).toEqual([
				{ Id: 1, WidgetType: "current-flow", Position: 0, Config: null },
				{
					Id: 2,
					WidgetType: "bucket-totals",
					Position: 1,
					Config: { type: "bucket-totals", monthsAgo: 2 },
				},
			]);
		});

		it("skips rows whose widget type is no longer in the catalog or is a prototype key", async () => {
			const rows: DashboardWidget[] = [
				{
					id: 1,
					user_id: 7,
					widget_type: "retired-widget",
					position: 0,
					config: null,
				},
				{
					id: 2,
					user_id: 7,
					widget_type: "toString",
					position: 1,
					config: null,
				},
				{
					id: 3,
					user_id: 7,
					widget_type: "goals-progress",
					position: 2,
					config: null,
				},
			];
			vi.mocked(dashboardWidgetRepository.getWidgetsByUserId).mockResolvedValue(
				rows,
			);

			expect(await service.getDashboardWidgets(7)).toEqual([
				{ Id: 3, WidgetType: "goals-progress", Position: 2, Config: null },
			]);
		});

		it("COR2-2: normalizes a stored pre-#49 hourly-heatmap monthsAgo config to null so the widget can resolve it", async () => {
			// What `normalizeWidgetConfig` wrote for an hourly-heatmap between #46 and #49.
			const legacy = { type: "hourly-heatmap", monthsAgo: 1 } as unknown as DashboardWidgetConfig;
			const rows: DashboardWidget[] = [
				{ id: 1, user_id: 7, widget_type: "hourly-heatmap", position: 0, config: legacy },
			];
			vi.mocked(dashboardWidgetRepository.getWidgetsByUserId).mockResolvedValue(rows);

			const [widget] = await service.getDashboardWidgets(7);
			const config = widget!.Config;

			expect(config).toBeNull();
			// The exact expression `HourlyHeatmapWidget.vue` evaluates.
			const range = (config?.type === "hourly-heatmap" ? config.dateRange : DEFAULT_DATE_RANGE) as DateRangeConfig;
			expect(() => resolveDateRange(range, DateTime.now().setZone("America/New_York"))).not.toThrow();
		});

		it("falls back to null when a stored widget row holds a malformed, out-of-range, or unstringifiable config", async () => {
			const unstringifiable = { toString: null };
			const rows: DashboardWidget[] = [
				{
					id: 1,
					user_id: 7,
					widget_type: "bucket-totals",
					position: 0,
					config: { type: "bucket-totals", monthsAgo: -5 } as unknown as DashboardWidgetConfig,
				},
				{
					id: 2,
					user_id: 7,
					widget_type: "bucket-totals",
					position: 1,
					config: { type: "bucket-totals", monthsAgo: Number.MAX_SAFE_INTEGER } as unknown as DashboardWidgetConfig,
				},
				{
					id: 3,
					user_id: 7,
					widget_type: "bucket-totals",
					position: 2,
					config: { type: "bucket-totals", monthsAgo: unstringifiable } as unknown as DashboardWidgetConfig,
				},
				{
					id: 4,
					user_id: 7,
					widget_type: "goal-completion-today",
					position: 3,
					config: { type: "goal-completion-today", xAxisSpan: unstringifiable } as unknown as DashboardWidgetConfig,
				},
				{
					id: 5,
					user_id: 7,
					widget_type: "hourly-heatmap",
					position: 4,
					config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: unstringifiable },
							end: { kind: "preset", preset: "today" },
						},
					} as unknown as DashboardWidgetConfig,
				},
			];
			vi.mocked(dashboardWidgetRepository.getWidgetsByUserId).mockResolvedValue(rows);

			expect(await service.getDashboardWidgets(7)).toEqual([
				{ Id: 1, WidgetType: "bucket-totals", Position: 0, Config: null },
				{ Id: 2, WidgetType: "bucket-totals", Position: 1, Config: null },
				{ Id: 3, WidgetType: "bucket-totals", Position: 2, Config: null },
				{ Id: 4, WidgetType: "goal-completion-today", Position: 3, Config: null },
				{ Id: 5, WidgetType: "hourly-heatmap", Position: 4, Config: null },
			]);
		});

		it("canonicalizes previously accepted legacy ISO fixed bounds on read instead of discarding the range", async () => {
			const rows: DashboardWidget[] = [
				{
					id: 1,
					user_id: 7,
					widget_type: "hourly-heatmap",
					position: 0,
					config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: "2026-W01-1" },
							end: { kind: "fixed", date: "2026-01-31" },
						},
					},
				},
				{
					id: 2,
					user_id: 7,
					widget_type: "hourly-heatmap",
					position: 1,
					config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: "+002026-01-01" },
							end: { kind: "fixed", date: "+0020260131" },
						},
					},
				},
				{
					id: 3,
					user_id: 7,
					widget_type: "hourly-heatmap",
					position: 2,
					config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: "2026-01-01T12:00:00" },
							end: { kind: "fixed", date: "2026-01-31" },
						},
					},
				},
				{
					id: 4,
					user_id: 7,
					widget_type: "hourly-heatmap",
					position: 3,
					config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: "2026-W01" },
							end: { kind: "fixed", date: "2026-01" },
						},
					},
				},
			];
			vi.mocked(dashboardWidgetRepository.getWidgetsByUserId).mockResolvedValue(rows);

			expect(await service.getDashboardWidgets(7)).toEqual([
				{
					Id: 1,
					WidgetType: "hourly-heatmap",
					Position: 0,
					Config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: "2025-12-29" },
							end: { kind: "fixed", date: "2026-01-31" },
						},
					},
				},
				{
					Id: 2,
					WidgetType: "hourly-heatmap",
					Position: 1,
					Config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: "2026-01-01" },
							end: { kind: "fixed", date: "2026-01-31" },
						},
					},
				},
				{
					Id: 3,
					WidgetType: "hourly-heatmap",
					Position: 2,
					Config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: "2026-01-01" },
							end: { kind: "fixed", date: "2026-01-31" },
						},
					},
				},
				{
					Id: 4,
					WidgetType: "hourly-heatmap",
					Position: 3,
					Config: {
						type: "hourly-heatmap",
						dateRange: {
							start: { kind: "fixed", date: "2025-12-29" },
							end: { kind: "fixed", date: "2026-01-01" },
						},
					},
				},
			]);
		});
	});

	describe("saveDashboardWidgets", () => {
		it("rejects an unknown widget type without writing", async () => {
			const result = await service.saveDashboardWidgets(7, [
				{ widgetType: "time-activity-today" },
				{ widgetType: "not-a-widget" },
			]);

			expect(result.Success).toBe(false);
			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(
				dashboardWidgetRepository.deleteWidgetsByUserId,
			).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.insertWidgets).not.toHaveBeenCalled();
		});

		it("rejects a malformed config for a config-bearing widget without writing", async () => {
			const result = await service.saveDashboardWidgets(7, [
				{ widgetType: "bucket-totals", config: { monthsAgo: -1 } },
			]);

			expect(result.Success).toBe(false);
			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.insertWidgets).not.toHaveBeenCalled();
		});

		it("replaces all widgets in one transaction, positioned by array order", async () => {
			const result = await service.saveDashboardWidgets(7, [
				{ widgetType: "goals-progress" },
				{ widgetType: "bucket-totals", config: { monthsAgo: 1 } },
				// config-less widget: any supplied config is ignored and stored as null
				{ widgetType: "time-activity-today", config: { anything: true } },
			]);

			expect(result.Success).toBe(true);
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
			expect(
				dashboardWidgetRepository.lockUserDashboard,
			).toHaveBeenCalledWith(7);
			expect(
				dashboardWidgetRepository.deleteWidgetsByUserId,
			).toHaveBeenCalledWith(7);
			expect(
				vi.mocked(dashboardWidgetRepository.lockUserDashboard).mock
					.invocationCallOrder[0],
			).toBeLessThan(
				vi.mocked(dashboardWidgetRepository.deleteWidgetsByUserId).mock
					.invocationCallOrder[0]!,
			);
			expect(dashboardWidgetRepository.insertWidgets).toHaveBeenCalledWith([
				{
					user_id: 7,
					widget_type: "goals-progress",
					position: 0,
					config: null,
				},
				{
					user_id: 7,
					widget_type: "bucket-totals",
					position: 1,
					config: { type: "bucket-totals", monthsAgo: 1 },
				},
				{
					user_id: 7,
					widget_type: "time-activity-today",
					position: 2,
					config: null,
				},
			]);
		});

		it("stores null for a config-bearing widget added with no config", async () => {
			await service.saveDashboardWidgets(7, [{ widgetType: "hourly-heatmap" }]);

			expect(dashboardWidgetRepository.insertWidgets).toHaveBeenCalledWith([
				{
					user_id: 7,
					widget_type: "hourly-heatmap",
					position: 0,
					config: null,
				},
			]);
		});

		it("normalises a valid hourly-heatmap date range config", async () => {
			const dateRange = {
				start: { kind: "preset", preset: "start-of-month" },
				end: { kind: "fixed", date: "2026-06-23" },
			};

			await service.saveDashboardWidgets(7, [
				{ widgetType: "hourly-heatmap", config: { dateRange } },
			]);

			expect(dashboardWidgetRepository.insertWidgets).toHaveBeenCalledWith([
				{
					user_id: 7,
					widget_type: "hourly-heatmap",
					position: 0,
					config: { type: "hourly-heatmap", dateRange },
				},
			]);
		});

		it("rejects a malformed hourly-heatmap date range without writing", async () => {
			const result = await service.saveDashboardWidgets(7, [
				{
					widgetType: "hourly-heatmap",
					config: {
						dateRange: {
							start: { kind: "preset", preset: "not-a-preset" },
							end: { kind: "preset", preset: "today" },
						},
					},
				},
			]);

			expect(result.Success).toBe(false);
			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.insertWidgets).not.toHaveBeenCalled();
		});

		it("treats a legacy hourly-heatmap config (monthsAgo only, no dateRange) as null", async () => {
			await service.saveDashboardWidgets(7, [
				{ widgetType: "hourly-heatmap", config: { monthsAgo: 2 } },
			]);

			expect(dashboardWidgetRepository.insertWidgets).toHaveBeenCalledWith([
				{
					user_id: 7,
					widget_type: "hourly-heatmap",
					position: 0,
					config: null,
				},
			]);
		});

		it("normalises a valid goal-completion-today x-axis span config", async () => {
			await service.saveDashboardWidgets(7, [
				{
					widgetType: "goal-completion-today",
					config: { xAxisSpan: "day-so-far" },
				},
			]);

			expect(dashboardWidgetRepository.insertWidgets).toHaveBeenCalledWith([
				{
					user_id: 7,
					widget_type: "goal-completion-today",
					position: 0,
					config: { type: "goal-completion-today", xAxisSpan: "day-so-far" },
				},
			]);
		});

		it("rejects an invalid goal-completion-today x-axis span without writing", async () => {
			const result = await service.saveDashboardWidgets(7, [
				{
					widgetType: "goal-completion-today",
					config: { xAxisSpan: "forever" },
				},
			]);

			expect(result.Success).toBe(false);
			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.insertWidgets).not.toHaveBeenCalled();
		});

		it("API-2: rejects prototype-chain widgetType names and null/non-object widget items without throwing", async () => {
			expect(isWidgetType("toString")).toBe(false);
			expect(isWidgetType("constructor")).toBe(false);
			expect(isWidgetType("__proto__")).toBe(false);

			const protoResult = await service.saveDashboardWidgets(7, [{ widgetType: "toString" }]);
			expect(protoResult.Success).toBe(false);

			const nullItemResult = await service.saveDashboardWidgets(7, [
				null as unknown as { widgetType: string },
			]);
			expect(nullItemResult.Success).toBe(false);

			const arrayItemResult = await service.saveDashboardWidgets(7, [
				[] as unknown as { widgetType: string },
			]);
			expect(arrayItemResult.Success).toBe(false);

			const nonArrayResult = await service.saveDashboardWidgets(
				7,
				"bad" as unknown as { widgetType: string }[],
			);
			expect(nonArrayResult.Success).toBe(false);

			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.lockUserDashboard).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.deleteWidgetsByUserId).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.insertWidgets).not.toHaveBeenCalled();
		});

		it("API-2: rejects array configs and non-YYYY-MM-DD fixed dates on hourly-heatmap", async () => {
			const arrayConfig = await service.saveDashboardWidgets(7, [
				{ widgetType: "hourly-heatmap", config: [] },
			]);
			expect(arrayConfig.Success).toBe(false);

			const partialIsoDate = await service.saveDashboardWidgets(7, [
				{
					widgetType: "hourly-heatmap",
					config: {
						dateRange: {
							start: { kind: "fixed", date: "2026" },
							end: { kind: "preset", preset: "today" },
						},
					},
				},
			]);
			expect(partialIsoDate.Success).toBe(false);

			const weekIsoDate = await service.saveDashboardWidgets(7, [
				{
					widgetType: "hourly-heatmap",
					config: {
						dateRange: {
							start: { kind: "fixed", date: "2026-W01-1" },
							end: { kind: "preset", preset: "today" },
						},
					},
				},
			]);
			expect(weekIsoDate.Success).toBe(false);

			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.deleteWidgetsByUserId).not.toHaveBeenCalled();
		});

		it("rejects out-of-range bucket-totals monthsAgo offsets and accepts bounded offsets", async () => {
			for (const monthsAgo of [MAX_MONTHS_AGO + 1, Number.MAX_SAFE_INTEGER]) {
				const refused = await service.saveDashboardWidgets(7, [
					{ widgetType: "bucket-totals", config: { monthsAgo } },
				]);
				expect(refused.Success).toBe(false);
			}
			expect(transactionManager.run).not.toHaveBeenCalled();

			for (const monthsAgo of [0, 3, MAX_MONTHS_AGO]) {
				const accepted = await service.saveDashboardWidgets(7, [
					{ widgetType: "bucket-totals", config: { monthsAgo } },
				]);
				expect(accepted.Success).toBe(true);
				const target = monthFromNow(DateTime.fromISO("2026-12-01", { zone: "America/New_York" }), monthsAgo);
				expect(() => monthRange(target.year, target.month)).not.toThrow();
			}
		});

		it("refuses non-primitive unstringifiable config values without throwing TypeError", async () => {
			const unstringifiable = { toString: null };

			const bucketTotals = await service.saveDashboardWidgets(7, [
				{ widgetType: "bucket-totals", config: { monthsAgo: unstringifiable } },
			]);
			expect(bucketTotals.Success).toBe(false);

			const goalCompletion = await service.saveDashboardWidgets(7, [
				{ widgetType: "goal-completion-today", config: { xAxisSpan: unstringifiable } },
			]);
			expect(goalCompletion.Success).toBe(false);

			const heatmap = await service.saveDashboardWidgets(7, [
				{
					widgetType: "hourly-heatmap",
					config: {
						dateRange: {
							start: { kind: "fixed", date: unstringifiable },
							end: { kind: "preset", preset: "today" },
						},
					},
				},
			]);
			expect(heatmap.Success).toBe(false);

			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.deleteWidgetsByUserId).not.toHaveBeenCalled();
		});
	});
});
