import { API_VERSION, MINIMUM_CLIENT_API_VERSION } from "~~/shared/api/changelog";
import type { ApiVersionView } from "~~/shared/types/view/ApiVersionView";

defineRouteMeta({
	openAPI: {
		tags: [
			"Server",
		],
		summary: "Get the API version",
		description: "Needs no API key. A client works with this server when the version it was built for is at least `MinimumClientApiVersion`, and `ApiVersion` is at least the oldest version the client supports. A server that answers 404 predates versioning; treat it as version 0.",
		security: [],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							required: [
								"ApiVersion",
								"MinimumClientApiVersion",
							],
							properties: {
								ApiVersion: {
									type: "integer",
									description: "The API version this server speaks. Goes up by one with every change to the API.",
								},
								MinimumClientApiVersion: {
									type: "integer",
									description: "The oldest version a client may have been built for and still work here",
								},
							},
						},
					},
				},
			},
		},
	},
});

// Public, because a client asks before anyone has signed in. It names the API
// version only, never the release or commit the instance runs.
export default defineEventHandler((): ApiVersionView => ({
	ApiVersion: API_VERSION,
	MinimumClientApiVersion: MINIMUM_CLIENT_API_VERSION,
}));
