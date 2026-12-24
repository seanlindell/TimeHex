import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		tags: [
			"Browser Triggers",
		],
		summary: "Reorder the synced browser triggers",
		description: "`ids` must list every one of the account's synced triggers exactly once, in the new order; anything else is refused with `Success: false` and changes nothing.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"ids",
						],
						properties: {
							ids: {
								type: "array",
								items: {
									type: "string",
									format: "uuid",
								},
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
	if (body == null) {
		return new ActionResult<null>(false, "Request body must be a JSON object", null);
	}

	const result = await resolve(event, "browserTriggerService").reorderTriggers(user.id, body.ids);
	return new ActionResult<null>(result.Success, result.Message, null);
});
