import authorizeRequest from "~/utils/authorizeRequest";
import { parseIsoDateParam } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Day Records",
		],
		summary: "Get day records for an inclusive date range",
		description: "Returns one record per day from `startDate` through `endDate`. The response carries no dates, so records are matched to days by position.\n\nReturns an empty list if either date parameter is missing or invalid, if `endDate` is before `startDate`, or if the range spans more than 62 days.\n\nDays the account has nothing to report on — future days, and days before its first logged entry — come back with a `null` `totalPercentage`.\n\nToday's record counts the running timer as the entry it becomes if stopped now, filed by your Entry Day Ownership setting.",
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

  const start = parseIsoDateParam(query.startDate);
  const end = parseIsoDateParam(query.endDate);

  if (start == null || end == null) {
    return [];
  }

  const dayRecordService = resolve(event, "dayRecordService");

  return await dayRecordService.getDayRecordsForRange(user.id, start, end);
});
