import authorizeRequest from "~/utils/authorizeRequest";
import isIsoDate from "~~/shared/utils/isIsoDate";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Get total logged duration per bucket over a date range",
		description: "Both query parameters are required; the range follows your timezone history (start of `startDate` through end of `endDate`). An entry crossing either end of the range counts by your Entry Day Ownership setting: wholly where it ends (`end_time`) or starts (`start_time`), or only the part inside the range (`split_time`). Returns an empty list if either parameter is missing or invalid.",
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

  return await resolve(event, "reportService").getBucketTotals(user.id, start, end);
});
