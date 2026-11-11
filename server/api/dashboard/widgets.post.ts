import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { SaveWidgetInput } from "~/utils/server/services/interfaces/IDashboardWidgetService";

defineRouteMeta({
	openAPI: {
		tags: [
			"Dashboard",
		],
		summary: "Replace the dashboard's widgets",
		description: "Replaces the whole layout with the posted list, in that order. Only `bucket-totals` (`{ monthsAgo }`), `hourly-heatmap` (`{ dateRange }`) and `goal-completion-today` (`{ xAxisSpan }`, `full-day` or `day-so-far`) keep a config; other widgets store null. An unknown widget type or a malformed config rejects the whole save, with the reason in `Message`.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"widgets",
						],
						properties: {
							widgets: {
								type: "array",
								items: {
									type: "object",
									required: [
										"widgetType",
									],
									properties: {
										widgetType: {
											$ref: "#/components/schemas/WidgetType",
										},
										config: {
											type: [
												"object",
												"null",
											],
											description: "Omit or null for the widget's default",
										},
									},
								},
							},
						},
					},
				},
			},
		},
		responses: {
			200: {
				description: "An ActionResult; check Success.",
				content: {
					"application/json": {
						schema: {
							$ref: "#/components/schemas/ActionResult",
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const body = await readBody(event);
	const widgets: SaveWidgetInput[] = Array.isArray(body?.widgets) ? body.widgets : [];

	const dashboardWidgetService = event.context.container.resolve("dashboardWidgetService");

	const result = await dashboardWidgetService.saveDashboardWidgets(user.id, widgets);

	return new ActionResult<null>(result.Success, result.Message, null);
});
