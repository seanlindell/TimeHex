import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Edit an entry",
		description: "Omitted fields keep their existing values. `newTags` replaces all existing tags on the entry.\n\nAn edit that moves the entry is held to the same bounds as creating one: start on or after 2000-01-01T00:00:00Z, end no more than 7 days from now, last at most 31 days. An entry already longer than 31 days (a timer left running is banked whole) may still be moved or shortened, but not lengthened.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
							"newTags",
						],
						properties: {
							id: {
								type: "integer",
							},
							description: {
								type: "string",
							},
							timeBucketId: {
								type: "integer",
							},
							startTime: {
								type: "integer",
								description: "Unix timestamp (seconds); the resulting start must stay before the resulting end",
							},
							endTime: {
								type: "integer",
								description: "Unix timestamp (seconds)",
							},
							newTags: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "Tag IDs; replaces all existing tags",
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
	const { id, description, timeBucketId, startTime, endTime, newTags } = await readBody(event);

	const entryService = resolve(event, "entryService");

	const updated = await entryService.editEntry(user.id, {
		id: Number(id),
		description,
		timeBucketId,
		startTime,
		endTime,
		newTags,
	});

	return new ActionResult<null>(
		updated,
		updated ? "Entry updated" : "Could not update entry",
		null,
	);
});
