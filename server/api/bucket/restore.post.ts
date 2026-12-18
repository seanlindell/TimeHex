import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Restore a soft-deleted bucket",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						$ref: "#/components/schemas/IdBody",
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
	if (bucketId == null) {
		return new ActionResult<null>(false, "Bucket not found, not deleted, or not authorized", null);
	}

	const bucketService = resolve(event, "bucketService");

	const restored = await bucketService.restoreBucket(bucketId, user.id);

	return new ActionResult<null>(
		restored,
		restored ? "Bucket restored" : "Bucket not found, not deleted, or not authorized",
		null,
	);
});
