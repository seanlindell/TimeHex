import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { BrowserTriggerSaveView } from "~/utils/server/services/interfaces/IBrowserTriggerService";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		tags: [
			"Browser Triggers",
		],
		summary: "Change a synced browser trigger",
		description: "Changes the fields sent; omitted ones keep their value. Send `expectedUpdatedAt` (the trigger's `UpdatedAt` when you read it) to refuse the edit, as `conflict`, when the trigger was changed elsewhere since — the stored trigger comes back in `ResponseObject.Trigger`.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
						],
						properties: {
							id: {
								type: "string",
								format: "uuid",
							},
							name: {
								type: "string",
								description: "1–255 characters",
							},
							enabled: {
								type: "boolean",
							},
							definition: {
								$ref: "#/components/schemas/TriggerDefinition",
							},
							expectedUpdatedAt: {
								type: "integer",
								description: "Optional guard: the `UpdatedAt` the client last read",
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

	const result = await resolve(event, "browserTriggerService").editTrigger(user.id, {
		id: body.id,
		name: body.name,
		enabled: body.enabled,
		definition: body.definition,
		expectedUpdatedAt: body.expectedUpdatedAt,
	});

	return new ActionResult<BrowserTriggerSaveView>(result.Success, result.Message, { Trigger: result.Trigger, Refusal: result.Refusal });
});
