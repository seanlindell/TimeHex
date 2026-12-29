import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		summary: "Delete a push token",
		description: "Stops pushes to a token registered with the calling API key. Returns `Success: false` when the key holds no such token.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: ["token"],
						properties: {
							token: {
								type: "string",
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
	const { apiKeyId } = await authorizeRequestDetailed(event);
	const body = await readJsonObject(event);
	const deleted = apiKeyId !== null && await resolve(event, "pushService").deleteToken(apiKeyId, body?.token);

	return new ActionResult<null>(
		deleted,
		deleted ? "Push token deleted" : "Push token not found",
		null,
	);
});
