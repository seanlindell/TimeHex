import authorizeRequest from "~/utils/authorizeRequest";
import { parseIsoDateParam } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goal Overrides",
		],
		summary: "List the goals an override for a date can be made on",
		description: "Editing a goal creates a new version with a new ID, and a day is scored by the version active at the end of that day, in the account's time zone history. These are those versions for `date`, active at its last second: the IDs `POST /api/goaloverride/create` and `POST /api/goaloverride/edit` accept as `timeGoalId` for that date, including days before the account's first entry, which have no day record. For today and later days they are the current goals. Empty for a date that is not yyyy-MM-dd or that a time zone change skipped.",
		parameters: [
			{
				name: "date",
				in: "query",
				required: true,
				description: "A calendar date, exactly yyyy-MM-dd",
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
									Code: {
										type: "string",
									},
									Color: {
										type: "string",
									},
									UserId: {
										type: "integer",
									},
									Favorite: {
										type: "boolean",
									},
									Weight: {
										type: "string",
										description: "A decimal number, as a string",
									},
									Hash: {
										type: [
											"string",
											"null",
										],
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

	const date = parseIsoDateParam(getQuery(event).date);
	if (date == null) {
		return [];
	}

	const goalOverrideService = resolve(event, "goalOverrideService");

	return await goalOverrideService.getGoalsScoringDate(user.id, date);
});
