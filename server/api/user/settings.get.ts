import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		summary: "Get the account's settings",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							required: [
								"Username",
								"Email",
								"EmailVerified",
								"TimezoneId",
								"EntryFillType",
								"GoalPercentageCalculationType",
								"ForgottenTimerHours",
								"DayCompletionStyle",
								"ClockFormat",
								"PendingEmail",
								"PendingEmailExpiresAt",
							],
							properties: {
								Username: {
									type: "string",
								},
								Email: {
									type: "string",
								},
								EmailVerified: {
									type: "boolean",
								},
								TimezoneId: {
									type: "integer",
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
								ForgottenTimerHours: {
									type: "number",
								},
								DayCompletionStyle: {
									type: "string",
									enum: [
										"dot",
										"corner_dot",
										"bar",
										"blocks",
										"ticks",
										"underline",
										"top_stripe",
										"left_rail",
										"tint",
										"tint_border",
										"colored_text",
									],
								},
								ClockFormat: {
									type: "string",
									description: "How times of day are shown. `automatic` leaves it to the client: its locale, or its device's 12/24-hour setting.",
									enum: [
										"automatic",
										"12_hour",
										"24_hour",
									],
								},
								PendingEmail: {
									type: [
										"string",
										"null",
									],
								},
								PendingEmailExpiresAt: {
									type: [
										"integer",
										"null",
									],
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

	const settingsService = resolve(event, "settingsService");

	return await settingsService.getUserSettings(user.id);
});
