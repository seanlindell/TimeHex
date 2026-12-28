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
