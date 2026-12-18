import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { GOAL_RANGE_MAX_SECONDS } from "~~/shared/utils/catalogValidation";
import {
	parseBoundedString,
	parseIsoDateParam,
	parsePositiveInt32,
	parseSafeInteger,
	VARCHAR_MAX_LENGTH,
} from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goal Overrides",
		],
		summary: "Edit a goal override",
		description: "Replaces the override's values. The affected day's cached record is refreshed (both days when the date changes). On failure, `ResponseObject` holds a user-facing reason.\n\nEditing a goal creates a new version with a new ID, and a day is scored by the version active at the end of that day (in the account's time zone history). `timeGoalId` must be that version: one of the goals `GET /api/goaloverride/goals?date=` lists for that date (for today and later days, the current goals). Any other version is rejected with `Success: false`, as is a date the account's time zone change skipped.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
							"timeGoalId",
							"date",
							"minimum",
							"maximum",
							"reason",
						],
						properties: {
							id: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
							},
							timeGoalId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
								description: "The goal version that scores `date`; see the description",
							},
							date: {
								type: "string",
								format: "date",
								description: "A calendar date, exactly yyyy-MM-dd; a timestamp is rejected",
							},
							minimum: {
								type: [
									"integer",
									"null",
								],
								minimum: 0,
								description: "Whole seconds between 0 and 604800, or null. A stored value above 604800 may be resubmitted unchanged.",
							},
							maximum: {
								type: [
									"integer",
									"null",
								],
								minimum: 0,
								description: "Whole seconds between 0 and 604800, or null. A stored value above 604800 may be resubmitted unchanged.",
							},
							reason: {
								type: "string",
								description: "1-255 characters",
							},
						},
					},
				},
			},
		},
		responses: {
			200: {
				description: "An ActionResult; check Success.",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
								Success: {
									type: "boolean",
									description: "Whether the action happened",
								},
								Message: {
									type: "string",
									description: "Developer-facing feedback",
								},
								ResponseObject: {
									type: [
										"string",
										"null",
									],
									description: "On failure, a user-facing reason",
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
	const body = await readJsonObject(event);
	if (body == null) {
		return new ActionResult<string | null>(false, "Could not update goal override", "Request body must be a JSON object.");
	}

	const overrideId = parsePositiveInt32(body.id);
	if (overrideId == null) {
		return new ActionResult<string | null>(false, "Could not update goal override", "Override not found.");
	}

	const timeGoalId = parsePositiveInt32(body.timeGoalId);
	if (timeGoalId == null) {
		return new ActionResult<string | null>(false, "Could not update goal override", "Goal not found.");
	}

	const date = parseIsoDateParam(body.date);
	if (date == null) {
		return new ActionResult<string | null>(false, "Could not update goal override", "Invalid date.");
	}

	// Accept any non-negative whole number here so `GoalOverrideService` can
	// exempt a legacy bound submitted unchanged while still refusing NaN,
	// floats, negatives, and non-numbers before touching the database.
	const minimum = body.minimum == null ? null : parseSafeInteger(body.minimum);
	if (body.minimum != null && (minimum == null || minimum < 0)) {
		return new ActionResult<string | null>(
			false,
			"Could not update goal override",
			`Minimum must be a whole number of seconds between 0 and ${GOAL_RANGE_MAX_SECONDS}.`,
		);
	}

	const maximum = body.maximum == null ? null : parseSafeInteger(body.maximum);
	if (body.maximum != null && (maximum == null || maximum < 0)) {
		return new ActionResult<string | null>(
			false,
			"Could not update goal override",
			`Maximum must be a whole number of seconds between 0 and ${GOAL_RANGE_MAX_SECONDS}.`,
		);
	}

	if (minimum != null && maximum != null && minimum > maximum) {
		return new ActionResult<string | null>(false, "Could not update goal override", "Minimum must not exceed maximum.");
	}

	const reason = parseBoundedString(body.reason, { minLength: 1, maxLength: VARCHAR_MAX_LENGTH, trim: true });
	if (reason == null) {
		return new ActionResult<string | null>(
			false,
			"Could not update goal override",
			typeof body.reason === "string" && body.reason.includes("\u0000")
				? "Reason can't contain a NUL character."
				: typeof body.reason === "string" && [...body.reason.trim()].length > VARCHAR_MAX_LENGTH
					? `Reason must be ${VARCHAR_MAX_LENGTH} characters or fewer.`
					: "A reason is required.",
		);
	}

	const goalOverrideService = resolve(event, "goalOverrideService");

	const result = await goalOverrideService.updateOverride(user.id, overrideId, {
		timeGoalId,
		date,
		minimum,
		maximum,
		reason,
	});

	// ResponseObject carries the user-facing rejection reason (null on success).
	return new ActionResult<string | null>(
		result.success,
		result.success ? "Goal override updated" : "Could not update goal override",
		result.error,
	);
});
