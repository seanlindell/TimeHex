import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Split an entry into two",
		description: "Deletes the original and creates two new entries. Tags are copied to both halves.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
							"splitTimestamp",
						],
						properties: {
							id: {
								type: "integer",
							},
							splitTimestamp: {
								type: "integer",
								description: "Unix timestamp to split at (seconds); must fall strictly inside the entry",
							},
							firstTimeBucketId: {
								type: "integer",
								description: "Defaults to original bucket",
							},
							secondTimeBucketId: {
								type: "integer",
								description: "Defaults to original bucket",
							},
							firstDescription: {
								type: "string",
								description: "Defaults to original description",
							},
							secondDescription: {
								type: "string",
								description: "Defaults to original description",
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

	const {
		id,
		firstTimeBucketId,
		secondTimeBucketId,
		firstDescription,
		secondDescription,
		splitTimestamp,
	} = await readBody(event);

	const entryService = event.context.container.resolve("entryService");

	const split = await entryService.splitEntry(user.id, {
		id: Number(id),
		firstTimeBucketId,
		secondTimeBucketId,
		firstDescription,
		secondDescription,
		splitTimestamp,
	});

	return new ActionResult<null>(
		split,
		split ? "Entry split" : "Could not split entry",
		null,
	);
});
