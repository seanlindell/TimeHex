import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Permanently delete a soft-deleted bucket",
		description: "Irreversible: also deletes the bucket's entries (and their tags), the running flow if it uses the bucket, its goal links, and cached day-record data. The bucket must be soft-deleted first.",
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
	const { id } = await readBody(event);

	const bucketService = event.context.container.resolve("bucketService");

	const deleted = await bucketService.permanentlyDeleteBucket(Number(id), user.id);

	return new ActionResult<null>(
		deleted,
		deleted ? "Bucket permanently deleted" : "Bucket not found, not soft-deleted, or not authorized",
		null,
	);
});
