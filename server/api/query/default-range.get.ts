import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import { defaultEntryQueryRange } from "~/utils/entryQueryDefaults";

defineRouteMeta({
	openAPI: {
		tags: [
			"Query",
		],
		summary: "Get the default current-month query time range in the account's timezone timeline",
		description: "Returns `[StartTime, EndTime]` for the account's current calendar month resolved through the account's timezone history (matching the monthly bucket totals report, including repeated midnights and mid-month timezone changes).",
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
									description: "Unix timestamp (seconds) opening the current month",
								},
								EndTime: {
									type: "integer",
									description: "Unix timestamp (seconds) opening the next month",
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
	const timezoneService = resolve(event, "timezoneService");
	const timeline = await timezoneService.getTimeline(user.id);

	const nowSeconds = Math.floor(Date.now() / 1000);
	const now = DateTime.fromSeconds(nowSeconds, { zone: timeline.zoneAt(nowSeconds) });
	const { startTime, endTime } = defaultEntryQueryRange(now, timeline);

	return {
		StartTime: startTime,
		EndTime: endTime,
	};
});
