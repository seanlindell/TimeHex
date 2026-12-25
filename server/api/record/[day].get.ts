import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import { parseIsoDateParam } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Day Records",
		],
		summary: "Get the day record for a single day",
		description: "`totalPercentage` is `null`, with an empty `goalStatuses`, for any day the account has nothing to report on: a future day, or one falling before its first logged entry.\n\nToday's record counts the running timer as the entry it becomes if stopped now, filed by your Entry Day Ownership setting. Returns HTTP 204 No Content when `day` is not a valid `yyyy-MM-dd` date.",
		parameters: [
			{
				name: "day",
				in: "path",
				required: true,
				description: "ISO date yyyy-MM-dd",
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
							$ref: "#/components/schemas/DayRecord",
						},
					},
				},
			},
			204: {
				description: "No Content — day is not a valid yyyy-MM-dd date.",
			},
		},
		$global: {
			components: {
				schemas: {
					DayRecord: {
						type: "object",
						properties: {
							totalPercentage: {
								type: [
									"number",
									"null",
								],
							},
							goalStatuses: {
								type: "array",
								items: {
									type: "object",
									properties: {
										goalId: {
											type: [
												"integer",
												"null",
											],
										},
										name: {
											type: [
												"string",
												"null",
											],
										},
										code: {
											type: [
												"string",
												"null",
											],
										},
										color: {
											type: [
												"string",
												"null",
											],
										},
										min: {
											type: [
												"integer",
												"null",
											],
											description: "Seconds",
										},
										max: {
											type: [
												"integer",
												"null",
											],
											description: "Seconds",
										},
										duration: {
											type: "integer",
											description: "Seconds",
										},
										weight: {
											type: [
												"string",
												"number",
												"null",
											],
										},
										overrideId: {
											type: [
												"integer",
												"null",
											],
											description: "Set when a goal override applies that day",
										},
										overrideReason: {
											type: [
												"string",
												"null",
											],
										},
										goalAddedUpdated: {
											type: "boolean",
											description: "True on the day the goal was added or updated",
										},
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
  const dayParam = parseIsoDateParam(event.context?.params?.day);
  if (dayParam == null) {
    return null;
  }

  const day = DateTime.fromISO(dayParam, { zone: "utc" });

  const dayRecordService = resolve(event, "dayRecordService");

  return await dayRecordService.getDayRecord(user.id, day);
});
