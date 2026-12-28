import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		summary: "Trade a one-time authorization code for an API key",
		security: [],
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"code",
							"codeVerifier",
						],
						properties: {
							code: {
								type: "string",
							},
							codeVerifier: {
								type: "string",
								description: "The PKCE verifier",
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
							required: [
								"Success",
								"Message",
								"ResponseObject",
							],
							properties: {
								Success: {
									type: "boolean",
								},
								Message: {
									type: "string",
								},
								ResponseObject: {
									type: [
										"object",
										"null",
									],
									oneOf: [
										{
											$ref: "#/components/schemas/NewApiKey",
										},
										{
											type: "null",
										},
									],
								},
							},
						},
					},
				},
			},
		},
	},
});

// The second half of connecting a client (the browser extension's sign-in;
// see `IClientAuthorizationService`): the client trades the one-time code the
// approving page gave it, with the PKCE verifier only it holds, for a device
// API key named after it. Unauthenticated by nature — the code and verifier
// are the credential — so it is throttled per address. Browser extensions
// call it cross-origin; `01.extensionCors.ts` answers their preflight.
export default defineEventHandler(async (event) => {
	const limit = await resolve(event, "rateLimitService").consume("clientTokenIp", getClientIp(event));
	if (!limit.Allowed) {
		return new ActionResult<NewApiKeyView | null>(false, "Rate limit exceeded (clientTokenIp)", null);
	}

	const body = await readJsonObject(event);
	const result = await resolve(event, "clientAuthorizationService").exchangeCode(body?.code, body?.codeVerifier);

	return new ActionResult<NewApiKeyView | null>(result.Success, result.Message, result.Key);
});
