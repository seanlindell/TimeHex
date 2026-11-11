import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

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
	const { id } = await readBody(event);

	const bucketService = event.context.container.resolve("bucketService");

	const restored = await bucketService.restoreBucket(Number(id), user.id);

	return new ActionResult<null>(
		restored,
		restored ? "Bucket restored" : "Bucket not found, not deleted, or not authorized",
		null,
	);
});
