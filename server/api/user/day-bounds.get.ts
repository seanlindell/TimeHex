import authorizeRequest from "~/utils/authorizeRequest";
import { parseIsoDateParam } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		summary: "Get when a day starts and ends for the account",
		parameters: [
			{
				name: "date",
				in: "query",
				required: true,
				schema: {
					type: "string",
					format: "date",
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
							required: [
								"DayStart",
								"NextDayStart",
								"Morning",
								"Zones",
							],
							properties: {
								DayStart: {
									type: "integer",
								},
								NextDayStart: {
									type: "integer",
								},
								Morning: {
									type: "integer",
								},
								Zones: {
									type: "array",
									description: "The time zones the account has been in, oldest first, each from `Since` until the next one. The first also covers all time before it.",
									items: {
										type: "object",
										required: [
											"Since",
											"Name",
										],
										properties: {
											Since: {
												type: "integer",
											},
											Name: {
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
			400: {
				description: "The date is missing or malformed.",
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const date = parseIsoDateParam(getQuery(event).date);
	if (date == null) {
		throw createError({ statusCode: 400, statusMessage: "date must be in YYYY-MM-DD format" });
	}

	const timezoneService = resolve(event, "timezoneService");
	return await timezoneService.getDayBounds(user.id, date);
});
