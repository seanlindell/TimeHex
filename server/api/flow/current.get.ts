import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Get the current running flow",
		description: "Returns `IsRunning: false` and an empty tag list when no flow is active.",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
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

	return await flowService.getCurrentFlow(user.id);
});
