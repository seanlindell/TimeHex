import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { BrowserTriggerSaveView } from "~/utils/server/services/interfaces/IBrowserTriggerService";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		tags: [
			"Browser Triggers",
		],
		summary: "Save a new synced browser trigger",
		description: "Adds the trigger after the account's others. The client may choose its UUID, which lets a trigger keep its id when it moves from one browser into the account and makes a retried create safe: sending the same id with the same content again succeeds without making a second copy, while a different trigger under that id is refused (`exists`). An account syncs at most 200 triggers.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"name",
							"definition",
						],
						properties: {
							id: {
								type: "string",
								format: "uuid",
								description: "Optional; the server picks one when omitted",
							},
							name: {
								type: "string",
								description: "1–255 characters",
							},
							enabled: {
								type: "boolean",
								description: "Defaults to true",
							},
							definition: {
								$ref: "#/components/schemas/TriggerDefinition",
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
									description: "Whether the trigger was saved",
								},
								Message: {
									type: "string",
									description: "What happened; for `invalid`, what is wrong with the rule, in words for the person editing it",
								},
								ResponseObject: {
									$ref: "#/components/schemas/BrowserTriggerSave",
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
		return new ActionResult<BrowserTriggerSaveView>(false, "Request body must be a JSON object", { Trigger: null, Refusal: "invalid" });
	}

	const result = await resolve(event, "browserTriggerService").createTrigger(user.id, {
		id: body.id,
		name: body.name,
		enabled: body.enabled,
		definition: body.definition,
	});

	return new ActionResult<BrowserTriggerSaveView>(result.Success, result.Message, { Trigger: result.Trigger, Refusal: result.Refusal });
});
