import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Get the current running flow",
		description: "Returns the current flow and the server clock. When no flow is active, `IsRunning` is false and `Tags` is empty.",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
								ServerTime: {
									type: "integer",
									description: "Server Unix timestamp in whole seconds, sampled after reading the current flow.",
								},
								Id: {
									type: [
										"integer",
										"null",
									],
									description: "Segment ID. Changes on switch or split and is used as expectedFlowId when adjusting.",
								},
								StartTime: {
									type: [
										"integer",
										"null",
									],
									description: "Unix timestamp (seconds)",
								},
								Duration: {
									type: [
										"number",
										"null",
									],
									description: "Seconds elapsed since start, with a fractional part",
								},
								Description: {
									type: [
										"string",
										"null",
									],
								},
								TimeBucketId: {
									type: [
										"integer",
										"null",
									],
								},
								TimeBucketName: {
									type: [
										"string",
										"null",
									],
								},
								TimeBucketCode: {
									type: [
										"string",
										"null",
									],
								},
								TimeBucketColor: {
									type: [
										"string",
										"null",
									],
								},
								Code: {
									type: [
										"string",
										"null",
									],
								},
								TextVersion: {
									type: [
										"string",
										"null",
									],
									description: "e.g. \"Work: 1h 23m\"",
								},
								IsRunning: {
									type: "boolean",
								},
								Tags: {
									type: "array",
									items: {
										type: "integer",
									},
									description: "Tag IDs",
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

	const flowService = resolve(event, "flowService");

	const flow = await flowService.getCurrentFlow(user.id);
	setResponseHeader(event, "Cache-Control", "no-store");
	return { ...flow, ServerTime: Math.floor(Date.now() / 1000) };
});
