import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import isIsoDate from "~~/shared/utils/isIsoDate";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Get total logged duration per bucket over a date range",
		description: "Both query parameters are required; the range is interpreted in your timezone (start of `startDate` through end of `endDate`). Returns an empty list if either parameter is missing or invalid.",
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
							type: "array",
							items: {
								type: "object",
								properties: {
									TimeBucketId: {
										type: "integer",
									},
									Name: {
										type: [
											"string",
											"null",
										],
									},
									Code: {
										type: [
											"string",
											"null",
										],
									},
									Color: {
										type: [
											"string",
											"null",
										],
									},
									TotalDuration: {
										type: "integer",
										description: "Seconds logged in range",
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
  const query = getQuery(event);

  const start = query.startDate?.toString();
  const end = query.endDate?.toString();

  if (!isIsoDate(start) || !isIsoDate(end)) {
    return [];
  }

  const timezoneService = event.context.container.resolve("timezoneService");

  const startTimezones = await timezoneService.getTimezonesForDay(user.id, start);
  const endTimezones = await timezoneService.getTimezonesForDay(user.id, end);

  const startTime = DateTime.fromISO(start, { zone: startTimezones.StartTimeZoneName }).startOf("day");
  // Exclusive upper bound: the first instant after the last requested day,
  // matching the half-open `[start, end)` convention the entry reads use.
  const endTime = DateTime.fromISO(end, { zone: endTimezones.EndTimeZoneName }).startOf("day").plus({ days: 1 });

  if (!startTime.isValid || !endTime.isValid) {
    return [];
  }

  const bucketService = event.context.container.resolve("bucketService");

  return await bucketService.getBucketTotals(user.id, Math.round(startTime.toSeconds()), Math.round(endTime.toSeconds()));
});
