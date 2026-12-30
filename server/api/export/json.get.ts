import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Export",
		],
		summary: "Export all account data as JSON",
		description: "The account's full history in one document: settings (with every time zone change), every bucket (deleted ones included), tag, finished entry and goal (with its buckets, ranges, active periods and overrides), and the dashboard layout. The time zone history is also given at the top level, so it is there for an account with no settings row. Ids are TimeHex's own and link the parts together. Times are Unix seconds; goal minimums and maximums are durations in seconds. Sent as an attachment named `timehex-export-<date>.json`. A read-only key is enough, and the export stays available whatever the account's subscription state.",
		responses: {
			200: {
				description: "The export, as a JSON attachment",
				content: {
					"application/json": {
						schema: {
							$ref: "#/components/schemas/DataExport",
						},
					},
				},
			},
			429: {
				$ref: "#/components/responses/ExportRateLimited",
			},
			503: {
				$ref: "#/components/responses/ExportBusy",
			},
		},
		$global: {
			components: {
				responses: {
					ExportBusy: {
						description: "The account or process is at its export build limit (`data.code` is `export_busy`). Retry after the number of seconds in Retry-After. If capacity fills during the hourly limit check, this attempt counts toward that limit.",
					},
					ExportRateLimited: {
						description: "More than 20 exports (JSON and CSV together) in the past hour. `Retry-After` gives the seconds to wait.",
					},
				},
				schemas: {
					DataExport: {
						type: "object",
						properties: {
							FormatVersion: {
								type: "integer",
								description: "Currently 1. Bumped when a field changes meaning or is removed; added fields keep it.",
							},
							ExportedAt: {
								type: "integer",
								description: "Unix seconds",
							},
							Settings: {
								type: [
									"object",
									"null",
								],
								description: "null for an account with no settings row",
								oneOf: [
									{
										$ref: "#/components/schemas/DataExportSettings",
									},
									{
										type: "null",
									},
								],
							},
							Buckets: {
								type: "array",
								items: {
									$ref: "#/components/schemas/DataExportBucket",
								},
							},
							Tags: {
								type: "array",
								items: {
									$ref: "#/components/schemas/DataExportTag",
								},
							},
							Entries: {
								type: "array",
								description: "Oldest first",
								items: {
									$ref: "#/components/schemas/DataExportEntry",
								},
							},
							Goals: {
								type: "array",
								items: {
									$ref: "#/components/schemas/DataExportGoal",
								},
							},
							TimezoneHistory: {
								type: "array",
								description: "Every time zone change, oldest first: the same list as `Settings.TimezoneHistory`, present even when `Settings` is null",
								items: {
									type: "object",
									properties: {
										Timezone: {
											type: [
												"string",
												"null",
											],
										},
										ChangedAt: {
											type: "integer",
											description: "Unix seconds",
										},
										ChangedBy: {
											type: "string",
										},
									},
								},
							},
							DashboardWidgets: {
								type: "array",
								description: "The dashboard layout, in display order",
								items: {
									type: "object",
									properties: {
										Id: {
											type: "integer",
										},
										WidgetType: {
											type: "string",
										},
										Position: {
											type: "integer",
										},
										Config: {
											type: [
												"object",
												"null",
											],
											description: "The widget's own settings, or null for one that has none",
										},
									},
								},
							},
							BrowserTriggers: {
								type: "array",
								description: "The browser triggers the account syncs, in run order. Triggers kept in one browser are not on the server.",
								items: {
									$ref: "#/components/schemas/BrowserTrigger",
								},
							},
						},
					},
					DataExportSettings: {
						type: "object",
						properties: {
							Timezone: {
								type: [
									"string",
									"null",
								],
								description: "IANA zone name",
							},
							EntryFillType: {
								type: "string",
								enum: [
									"end_time",
									"start_time",
									"split_time",
								],
							},
							GoalPercentageCalculationType: {
								type: "string",
								enum: [
									"weight_per_goal",
									"weight_per_minute",
								],
							},
							ForgottenTimerHours: { type: "integer", description: "Reminder interval in hours; 0 disables reminders." },
							DayCompletionStyle: {
								type: "string",
							},
							ClockFormat: {
								type: "string",
								description: "How the account shows times of day: automatic, 12_hour or 24_hour",
							},
							TimezoneHistory: {
								type: "array",
								description: "Oldest first",
								items: {
									type: "object",
									properties: {
										Timezone: {
											type: [
												"string",
												"null",
											],
										},
										ChangedAt: {
											type: "integer",
											description: "Unix seconds",
										},
										ChangedBy: {
											type: "string",
										},
									},
								},
							},
						},
					},
					DataExportBucket: {
						type: "object",
						properties: {
							Id: {
								type: "integer",
							},
							Name: {
								type: "string",
							},
							Code: {
								type: "string",
							},
							Color: {
								type: "string",
							},
							Deleted: {
								type: "boolean",
								description: "Soft-deleted buckets are included, since entries still point at them",
							},
						},
					},
					DataExportTag: {
						type: "object",
						properties: {
							Id: {
								type: "integer",
							},
							Name: {
								type: "string",
							},
							Code: {
								type: "string",
							},
							Color: {
								type: "string",
							},
						},
					},
					DataExportEntry: {
						type: "object",
						properties: {
							Id: {
								type: "integer",
							},
							BucketId: {
								type: "integer",
							},
							StartTime: {
								type: "integer",
								description: "Unix seconds",
							},
							EndTime: {
								type: "integer",
								description: "Unix seconds",
							},
							Description: {
								type: [
									"string",
									"null",
								],
							},
							TagIds: {
								type: "array",
								items: {
									type: "integer",
								},
							},
						},
					},
					DataExportGoal: {
						type: "object",
						properties: {
							Id: {
								type: "integer",
							},
							Name: {
								type: "string",
							},
							Code: {
								type: "string",
							},
							Color: {
								type: "string",
							},
							Favorite: {
								type: "boolean",
							},
							Weight: {
								type: "string",
								description: "Decimal, as a string so no precision is lost",
							},
							BucketIds: {
								type: "array",
								items: {
									type: "integer",
								},
							},
							Ranges: {
								type: "array",
								items: {
									type: "object",
									properties: {
										TimeType: {
											type: "string",
											enum: [
												"all_days",
												"monday",
												"tuesday",
												"wednesday",
												"thursday",
												"friday",
												"saturday",
												"sunday",
												"weekdays",
												"weekends",
											],
										},
										Minimum: {
											type: [
												"integer",
												"null",
											],
											description: "Seconds",
										},
										Maximum: {
											type: [
												"integer",
												"null",
											],
											description: "Seconds",
										},
									},
								},
							},
							Periods: {
								type: "array",
								description: "When the goal was live",
								items: {
									type: "object",
									properties: {
										StartTime: {
											type: "integer",
											description: "Unix seconds",
										},
										EndTime: {
											type: [
												"integer",
												"null",
											],
											description: "Unix seconds; null while the goal is live",
										},
									},
								},
							},
							Overrides: {
								type: "array",
								items: {
									type: "object",
									properties: {
										Id: {
											type: "integer",
										},
										Date: {
											type: "string",
											format: "date",
										},
										Minimum: {
											type: [
												"integer",
												"null",
											],
											description: "Seconds",
										},
										Maximum: {
											type: [
												"integer",
												"null",
											],
											description: "Seconds",
										},
										Reason: {
											type: "string",
										},
									},
								},
							},
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const dataExportService = resolve(event, "dataExportService");

	return await sendDataExport(event, user, (userId) => dataExportService.getJsonFile(userId));
});
