import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parseBoundedString, VARCHAR_MAX_LENGTH } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		summary: "Set the account's timezone by name",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"timezoneName",
						],
						properties: {
							timezoneName: {
								type: "string",
								description: "IANA name",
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
							$ref: "#/components/schemas/ActionResult",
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

	const timezoneName = parseBoundedString(body?.timezoneName, {
		minLength: 1,
		maxLength: VARCHAR_MAX_LENGTH,
		trim: true,
	});
	if (timezoneName == null) {
		return new ActionResult<null>(false, "A timezone name is required", null);
	}

	const settingsService = resolve(event, "settingsService");

	const result = await settingsService.updateTimezoneByName(user.id, user.username, timezoneName);

	return new ActionResult<null>(result.Success, result.Message, null);
});
