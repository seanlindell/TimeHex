import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Delete an entry",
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