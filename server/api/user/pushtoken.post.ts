import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		summary: "Register a push token",
		description: "Saves a token the server can push timer changes to, for the device signed in with the calling API key. It replaces the key's earlier token of the same kind, and is deleted with the key.\n\nReturns `Success: false` when called without an API key, when the token is not valid, or when the server is not set up to push to the platform (`GET /api/auth/providers`).",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: ["platform", "kind", "token"],
						properties: {
							platform: {
								type: "string",
								enum: ["ios"],
							},
							kind: {
								type: "string",
								enum: ["live_activity_update", "live_activity_start"],
								description: "`live_activity_update`: the token of the Live Activity the device is showing. `live_activity_start`: the device's push-to-start token.",
							},
							token: {
								type: "string",
								description: "The token's bytes in hexadecimal, 1,024 characters at most.",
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
	if (apiKeyId === null) {
		return new ActionResult<null>(false, "Push tokens belong to a device signed in with an API key", null);
	}

	const body = await readJsonObject(event);
	const saved = await resolve(event, "pushService").registerToken(apiKeyId, {
		platform: body?.platform,
		kind: body?.kind,
		token: body?.token,
	});

	return new ActionResult<null>(
		saved,
		saved ? "Push token saved" : "Push token not saved: it is not valid, or this server does not push to that platform",
		null,
	);
});
