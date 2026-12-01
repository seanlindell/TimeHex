import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Query",
		],
		summary: "Get a calendar month's query time range in the account's timezone timeline",
		description: "Returns `[StartTime, EndTime]` for the requested calendar month (or the account's current calendar month when `month` is omitted), resolved through the account's timezone history so boundaries match the monthly bucket totals report across repeated midnights and timezone changes. Bounds before the Unix epoch are clamped to zero for use with the custom query endpoint.",
		parameters: [
			{
				name: "month",
				in: "query",
				description: "Optional calendar month in `YYYY-MM` format (`1970-01` through `2999-12`); omit for the account's current month",
				schema: {
					type: "string",
					example: "2026-11",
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
								StartTime: {
									type: "integer",
									minimum: 0,
									description: "Unix timestamp (seconds) opening the month",
								},
								EndTime: {
									type: "integer",
									minimum: 0,
									description: "Unix timestamp (seconds) opening the next month",
								},
							},
						},
					},
				},
			},
			400: {
				description: "Invalid month parameter",
			},
		},
	},
});

const MONTH_PATTERN = /^(19[7-9]\d|2\d{3})-(0[1-9]|1[0-2])$/;

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const query = getQuery(event);

	let targetMonth: { year: number; month: number } | undefined;
	if (query.month !== undefined && query.month !== "") {
		if (typeof query.month !== "string") {
			throw createError({ statusCode: 400, statusMessage: "month must be in YYYY-MM format (1970-01 to 2999-12)" });
		}
		const match = MONTH_PATTERN.exec(query.month);
		if (!match) {
			throw createError({ statusCode: 400, statusMessage: "month must be in YYYY-MM format (1970-01 to 2999-12)" });
		}
		targetMonth = { year: Number(match[1]), month: Number(match[2]) };
	}

	return await resolve(event, "reportService").getMonthQueryRange(user.id, targetMonth);
});
