import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Tags",
		],
		summary: "Get all tags",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								$ref: "#/components/schemas/Tag",
							},
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					Tag: {
						type: "object",
						properties: {
							Id: {
								type: "integer",
							},
							Name: {
								type: "string",
							},
							Code: {
								type: "string",
							},
							Color: {
								type: "string",
							},
							UserId: {
								type: "integer",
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
    
    const tagService =  event.context.container.resolve("tagService");

    return tagService.getAllTags(user.id);
});