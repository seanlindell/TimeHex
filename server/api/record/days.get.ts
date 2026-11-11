import authorizeRequest from "~/utils/authorizeRequest";
import isIsoDate from "~~/shared/utils/isIsoDate";

defineRouteMeta({
	openAPI: {
		tags: [
			"Day Records",
		],
		summary: "Get day records for an inclusive date range",
		description: "Returns one record per day from `startDate` through `endDate`. The response carries no dates, so records are matched to days by position.\n\nReturns an empty list if either date parameter is missing or invalid.\n\nDays the account has nothing to report on — future days, and days before its first logged entry — come back with a `null` `totalPercentage`.",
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
								$ref: "#/components/schemas/DayRecord",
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

  const dayRecordService = event.context.container.resolve("dayRecordService");

  return await dayRecordService.getDayRecordsForRange(user.id, start, end);
});
