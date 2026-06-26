import { describe, it, expect, beforeEach, vi } from "vitest";
import { DashboardWidgetService } from "~~/app/utils/server/services/DashboardWidgetService";
import {
	mockDashboardWidgetRepository,
	mockTransactionManager,
} from "../helpers/mocks";
import type { IDashboardWidgetRepository } from "~~/app/utils/server/repositories/interfaces/IDashboardWidgetRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { DashboardWidget } from "~~/shared/types/repository/DashboardWidget";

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

		it("skips rows whose widget type is no longer in the catalog", async () => {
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
					widget_type: "goals-progress",
					position: 1,
					config: null,
				},
			];
			vi.mocked(dashboardWidgetRepository.getWidgetsByUserId).mockResolvedValue(
				rows,
			);

			expect(await service.getDashboardWidgets(7)).toEqual([
				{ Id: 2, WidgetType: "goals-progress", Position: 1, Config: null },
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
				dashboardWidgetRepository.deleteWidgetsByUserId,
			).toHaveBeenCalledWith(7);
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
	});
});
