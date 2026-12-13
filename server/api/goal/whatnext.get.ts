import authorizeRequest from "~/utils/authorizeRequest";
import type { WhatNextView } from "~~/shared/types/view/WhatNextView";
import { parseWhatNextMinutes } from "~~/shared/utils/whatNextMinutes";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Rank buckets by what the next few minutes in each would do to today's percentage",
		description: "\"What next?\" Simulates spending `minutes` more in each active bucket, starting now, and ranks the buckets by the change in today's goal-completion percentage, through the same calculation as the day reports: today's goals, ranges, one-off overrides and weights, and your percentage calculation type. The running flow counts as the entry it would be if stopped now. An entry crossing midnight counts by your Entry Day Ownership setting, as in every report, and the window stops at midnight (`EndsAtMidnight`): only today is ranked. A bucket that would push a goal past its maximum shows a negative `Gain`. Durations are seconds; percentages are percentage points, rounded to two decimals.",
		parameters: [
			{
				name: "minutes",
				in: "query",
				description: "Length of the simulated window, in whole minutes. Defaults to 30 when missing or not a whole number; values outside 1–720 are clamped.",
				schema: {
					type: "integer",
					minimum: 1,
					maximum: 720,
					default: 30,
				},
			},
		],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
								RequestedSeconds: {
									type: "integer",
									description: "The window asked for",
								},
								WindowSeconds: {
									type: "integer",
									description: "The window simulated: the one asked for, cut short at midnight",
								},
								EndsAtMidnight: {
									type: "boolean",
									description: "True when midnight cuts the window short",
								},
								SecondsLeftToday: {
									type: "integer",
								},
								CalculationType: {
									type: ["string", "null"],
									oneOf: [
										{
											type: "string",
											enum: [
												"weight_per_goal",
												"weight_per_minute",
											],
										},
										{
											type: "null",
										},
									],
								},
								CurrentPercentage: {
									type: "number",
									description: "Today's percentage now, counting the running flow as if stopped now",
								},
								RunningBucketId: {
									type: [
										"integer",
										"null",
									],
								},
								Goals: {
									type: "array",
									description: "Every goal counted today, and what it still needs",
									items: {
										type: "object",
										properties: {
											GoalId: {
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
											Weight: {
												type: "number",
											},
											Minimum: {
												type: [
													"integer",
													"null",
												],
												description: "Today's minimum, after any override",
											},
											Maximum: {
												type: [
													"integer",
													"null",
												],
												description: "Today's maximum, after any override",
											},
											Duration: {
												type: "integer",
												description: "Time counted today, the running flow included as if stopped now",
											},
											Status: {
												type: "string",
												enum: [
													"complete",
													"incomplete",
													"over",
												],
											},
											RemainingToMinimum: {
												type: [
													"integer",
													"null",
												],
												description: "Time still needed to reach the minimum; null with no minimum",
											},
											RoomBeforeMaximum: {
												type: [
													"integer",
													"null",
												],
												description: "Time that can still go in before the maximum is passed, capped at the time left today; null with no maximum",
											},
											MinimumReachableToday: {
												type: "boolean",
											},
										},
									},
								},
								Suggestions: {
									type: "array",
									description: "Every active bucket, best first",
									items: {
										type: "object",
										properties: {
											BucketId: {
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
											IsRunning: {
												type: "boolean",
												description: "The flow is running in this bucket now",
											},
											Percentage: {
												type: "number",
												description: "Today's percentage after the window",
											},
											Gain: {
												type: "number",
												description: "Percentage points gained from the unrounded before/after percentages, then rounded to two decimals; may differ from Percentage minus CurrentPercentage because those fields are rounded separately. Negative when the window costs",
											},
											Goals: {
												type: "array",
												description: "Each goal the bucket feeds, with its part of the Gain; parts are rounded independently and may not sum exactly to the rounded total",
												items: {
													type: "object",
													properties: {
														GoalId: {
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
														Gain: {
															type: "number",
														},
														DurationAfter: {
															type: "integer",
														},
														StatusAfter: {
															type: "string",
															enum: [
																"complete",
																"incomplete",
																"over",
															],
														},
														RemainingToMinimumAfter: {
															type: [
																"integer",
																"null",
															],
														},
														OverMaximumAfter: {
															type: "boolean",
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
				},
			},
		},
	},
});

export default defineEventHandler(async (event): Promise<WhatNextView> => {
	const user = await authorizeRequest(event);

	const minutes = parseWhatNextMinutes(getQuery(event).minutes);

	const suggestionService = resolve(event, "suggestionService");

	return await suggestionService.getWhatNext(user.id, minutes);
});
