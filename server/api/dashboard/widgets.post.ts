import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { SaveWidgetInput } from "~/utils/server/services/interfaces/IDashboardWidgetService";

defineRouteMeta({
	openAPI: {
		tags: [
			"Dashboard",
		],
		summary: "Replace the dashboard's widgets",
		description: "Replaces the whole layout with the posted list, in that order. Omit `config` or pass `null` for a widget's default; config-less widgets always store `null`. Supported configs: `bucket-totals` (`{ monthsAgo }`, integer `0`–`1200`), `hourly-heatmap` (`{ dateRange: { start, end } }` where each bound is `{ kind: \"preset\", preset }` or `{ kind: \"fixed\", date }` with `date` in `YYYY-MM-DD`; omitting `dateRange` or posting a legacy `monthsAgo`-only object normalizes to `null` for the default current-month range), and `goal-completion-today` (`{ xAxisSpan }`, `full-day` or `day-so-far`). A missing or non-array `widgets` field, a malformed widget entry, an unknown widget type, or a malformed config rejects the whole save (`Success: false`), with the reason in `Message`.",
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
											description: "Omit or null for the widget's default. Config-less widgets ignore any object and store null.",
											oneOf: [
												{
													type: "null",
												},
												{
													type: "object",
													description: "Config for `bucket-totals`",
													required: [
														"monthsAgo",
													],
													properties: {
														monthsAgo: {
															type: "integer",
															minimum: 0,
															maximum: 1200,
															description: "Relative month offset (0 = current month, max 1200)",
														},
													},
												},
												{
													type: "object",
													description: "Config for `hourly-heatmap`; omitting `dateRange` or passing null normalizes to the default current-month range (`null`)",
													properties: {
														dateRange: {
															type: [
																"object",
																"null",
															],
															oneOf: [
																{
																	type: "null",
																},
																{
																	type: "object",
																	required: [
																		"start",
																		"end",
																	],
																	properties: {
																		start: {
																			$ref: "#/components/schemas/WidgetDateBound",
																		},
																		end: {
																			$ref: "#/components/schemas/WidgetDateBound",
																		},
																	},
																},
															],
														},
													},
												},
												{
													type: "object",
													description: "Config for `goal-completion-today`",
													required: [
														"xAxisSpan",
													],
													properties: {
														xAxisSpan: {
															type: "string",
															enum: [
																"full-day",
																"day-so-far",
															],
														},
													},
												},
												{
													type: "object",
													description: "Ignored for config-less widgets (stored as null)",
												},
											],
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
		$global: {
			components: {
				schemas: {
					WidgetDateBound: {
						type: "object",
						oneOf: [
							{
								type: "object",
								required: [
									"kind",
									"preset",
								],
								properties: {
									kind: {
										type: "string",
										enum: [
											"preset",
										],
									},
									preset: {
										type: "string",
										enum: [
											"today",
											"start-of-week",
											"end-of-week",
											"start-of-month",
											"end-of-month",
											"start-of-year",
											"end-of-year",
										],
									},
								},
							},
							{
								type: "object",
								required: [
									"kind",
									"date",
								],
								properties: {
									kind: {
										type: "string",
										enum: [
											"fixed",
										],
									},
									date: {
										type: "string",
										format: "date",
										description: "Calendar date in YYYY-MM-DD format",
										example: "2026-06-23",
									},
								},
							},
						],
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const body = await readBody(event);
	if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.widgets)) {
		return new ActionResult<null>(false, "widgets must be an array", null);
	}
	const widgets: SaveWidgetInput[] = body.widgets;

	const dashboardWidgetService = resolve(event, "dashboardWidgetService");

	const result = await dashboardWidgetService.saveDashboardWidgets(user.id, widgets);

	return new ActionResult<null>(result.Success, result.Message, null);
});
