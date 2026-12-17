import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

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
								minimum: 1,
								maximum: 2147483647,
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
	const body = await readJsonObject(event);
	const bucketId = parsePositiveInt32(body?.id);
	if (body == null || bucketId == null) {
		return new ActionResult<null>(false, "Bucket not found or not authorized", null);
	}
	const { name, code, color } = body;

	const bucketService = resolve(event, "bucketService");

	const result = await bucketService.updateBucket(bucketId, user.id, name, code, color);

	return new ActionResult<null>(
		result.success,
		result.success ? "Bucket updated" : result.error ?? "Bucket not found or not authorized",
		null,
	);
});
