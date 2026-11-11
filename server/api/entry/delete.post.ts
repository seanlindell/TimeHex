import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Delete an entry",
		description: "Returns `null` rather than an ActionResult when `id` is missing or not a positive number.",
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
				description: "An ActionResult; check Success. A body of null when id is not a positive number.",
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
    const { id } = await readBody(event);

    const entryId = Number(id);
    if (!(entryId > 0)) {
        return null;
    }

    const container = event.context.container;
    const entryService = container.resolve("entryService");
    
    const deleteResult = await entryService.deleteEntryById(entryId, user.id);
    return new ActionResult<null>(
        deleteResult, 
        deleteResult 
            ? "Entry deleted" 
            : "Entry not found",
        null);
});