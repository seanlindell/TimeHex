import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Delete an entry",
		description: "Returns `null` rather than an ActionResult when `id` is missing or not a positive 32-bit integer.",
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
				description: "An ActionResult; check Success. A body of null when id is not a positive 32-bit integer.",
				content: {
					"application/json": {
						schema: {
							type: [
								"object",
								"null",
							],
							oneOf: [
								{
									$ref: "#/components/schemas/ActionResult",
								},
								{
									type: "null",
								},
							],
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

    const entryId = parsePositiveInt32(body?.id);
    if (entryId == null) {
        return null;
    }

    const entryService = resolve(event, "entryService");
    
    const deleteResult = await entryService.deleteEntryById(entryId, user.id);
    return new ActionResult<null>(
        deleteResult, 
        deleteResult 
            ? "Entry deleted" 
            : "Entry not found",
        null);
});