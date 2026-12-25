import authorizeRequest from "~/utils/authorizeRequest";
import { parsePositiveInt32Param } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Preview what permanently deleting a soft-deleted bucket would remove",
		description: "Returns HTTP 204 No Content unless the bucket is yours and soft-deleted.",
		parameters: [
			{
				name: "id",
				in: "path",
				required: true,
				description: "Bucket ID",
				schema: {
					type: "integer",
					minimum: 1,
					maximum: 2147483647,
				},
			},
		],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
								EntryCount: {
									type: "integer",
								},
								HasRunningTimer: {
									type: "boolean",
								},
							},
						},
					},
				},
			},
			204: {
				description: "No Content — the bucket does not exist, is not yours, is not soft-deleted, or the ID is invalid.",
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const bucketId = parsePositiveInt32Param(event.context.params?.id);
	if (bucketId == null) {
		return null;
	}

	const bucketService = resolve(event, "bucketService");

	return await bucketService.getDeleteImpact(bucketId, user.id);
});
