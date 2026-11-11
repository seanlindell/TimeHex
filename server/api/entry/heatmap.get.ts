import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import type { HourlyHeatmapView } from "~~/shared/types/view/HourlyHeatmapView";
import isIsoDate from "~~/shared/utils/isIsoDate";

const emptyHeatmap: HourlyHeatmapView = {
  Buckets: [],
  Weekly: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => null)),
  Combined: Array.from({ length: 24 }, () => null),
};

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Get an hourly activity heatmap over a date range",
		description: "For each day-of-week / hour-of-day slot, returns the bucket with the most logged time. Both query parameters are required; the range is interpreted in your timezone (start of `startDate` through end of `endDate`). Returns an empty heatmap if either parameter is missing or invalid.",
		parameters: [
			{
				$ref: "#/components/parameters/StartDate",
			},
			{
				$ref: "#/components/parameters/EndDate",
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
								Buckets: {
									type: "array",
									items: {
										type: "object",
										properties: {
											Id: {
												type: "integer",
											},
											Name: {
												type: "string",
											},
											Color: {
												type: "string",
											},
										},
									},
									description: "Legend: buckets referenced by the cells below",
								},
								Weekly: {
									type: "array",
									items: {
										type: "array",
										items: {
											type: [
												"integer",
												"null",
											],
										},
									},
									description: "Weekly[dayOfWeek][hour] = winning bucket Id (dayOfWeek 0 = Sunday … 6 = Saturday, hour 0–23), or null when nothing was logged in that slot",
								},
								Combined: {
									type: "array",
									items: {
										type: [
											"integer",
											"null",
										],
									},
									description: "Combined[hour] = winning bucket Id across all days of the week, or null",
								},
							},
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event): Promise<HourlyHeatmapView> => {
  const user = await authorizeRequest(event);
  const query = getQuery(event);

  const start = query.startDate?.toString();
  const end = query.endDate?.toString();

  if (!isIsoDate(start) || !isIsoDate(end)) {
    return emptyHeatmap;
  }

  const timezoneService = event.context.container.resolve("timezoneService");
  const { StartTimeZoneName: zone } = await timezoneService.getTimezonesForDay(user.id, start);

  const startTime = DateTime.fromISO(start, { zone }).startOf("day");
  // Exclusive upper bound: the first instant after the last requested day,
  // matching the half-open `[start, end)` convention the entry reads use.
  const endTime = DateTime.fromISO(end, { zone }).startOf("day").plus({ days: 1 });

  if (!startTime.isValid || !endTime.isValid) {
    return emptyHeatmap;
  }

  const entryService = event.context.container.resolve("entryService");

  return await entryService.getHourlyBucketHeatmap(
    user.id,
    Math.round(startTime.toSeconds()),
    Math.round(endTime.toSeconds()),
    zone,
  );
});
