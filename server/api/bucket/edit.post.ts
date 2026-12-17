import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Edit a bucket",
		description: "Omitted fields keep their existing values. On a rejected value, `Message` says which field was wrong. A deleted (archived) bucket is refused; restore it first.",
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
								type: "integer",
							},
							name: {
								type: "string",
								description: "1-255 characters",
							},
							code: {
								type: "string",
								description: "3-4 letters or digits",
							},
							color: {
								type: "string",
								description: "Hex: #rgb or #rrggbb",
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
	const { id, name, code, color } = await readBody(event);

	const bucketService = resolve(event, "bucketService");

	const result = await bucketService.updateBucket(Number(id), user.id, name, code, color);

	return new ActionResult<null>(
		result.success,
		result.success ? "Bucket updated" : result.error ?? "Bucket not found or not authorized",
		null,
	);
});
