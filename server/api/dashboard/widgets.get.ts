import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Dashboard",
		],
		summary: "Get the dashboard's widgets, in order",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								type: "object",
								properties: {
									Id: {
										type: "integer",
									},
									WidgetType: {
										$ref: "#/components/schemas/WidgetType",
									},
									Position: {
										type: "integer",
										description: "0-based, in display order",
									},
									Config: {
										type: [
											"object",
											"null",
										],
										description: "Per-widget settings; null means the widget's default",
									},
								},
							},
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					WidgetType: {
						type: "string",
						enum: [
							"time-activity-today",
							"current-flow",
							"goals-progress",
							"day-goal-progress",
							"goal-completion-today",
							"bucket-totals",
							"hourly-heatmap",
							"what-next",
						],
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const dashboardWidgetService = resolve(event, "dashboardWidgetService");

	return await dashboardWidgetService.getDashboardWidgets(user.id);
});
